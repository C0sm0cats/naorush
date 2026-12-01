import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CAMPAIGN, LEVELS, ROOM_W } from '../src/data/levels/index.js';
import { LCP7 } from '../src/data/levels/lcp7.js';
import { HERO, TILE, createSim, setHardcore, step, tileAt } from '../src/game/sim.js';
import { solve } from '../src/game/solver.js';

const HEROES = /** @type {const} */ (['kevin', 'charline']);

/**
 * Is the tile around a secret closed off by walls and archive boxes, so that only
 * knocking boxes down opens it? (A flood fill through everything that is not
 * structure or a box: it must stay inside the map and meet at least one box.)
 * @param {import('../src/game/sim.js').Sim} sim @param {{x: number, y: number}} spot
 */
function sealedByBoxes(sim, spot) {
  const seen = new Set();
  const todo = [[Math.floor(spot.x), Math.floor(spot.y)]];
  let boxes = 0;
  while (todo.length) {
    const [c, r] = /** @type {[number, number]} */ (todo.pop());
    if (c < 0 || c >= sim.w || r < 0 || r >= sim.h) return false;
    const k = c + r * sim.w;
    if (seen.has(k)) continue;
    const t = tileAt(sim, c, r);
    if (t === TILE.CRATE) {
      boxes++;
      continue;
    }
    if (t === TILE.SOLID) continue;
    seen.add(k);
    // A pocket the size of a room is no niche.
    if (seen.size > 60) return false;
    todo.push([c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]);
  }
  return boxes > 0;
}
/** Solver proofs are long searches (boss stages most of all): generous time limits. */
const SEARCH = 300_000;
const BOSS_SEARCH = 900_000;

describe.each(LEVELS)('$name', (level) => {
  it.each(HEROES)(
    '%s can finish it',
    (hero) => {
      const result = solve(createSim(level, hero), {
        // A boss stage adds the duel (its phases and risers) to the search.
        // Rodolphe's 70-second duel alone takes most of a boss stage's search.
        maxNodes: level.boss ? 500000 : 200000,
        allowDamage: Boolean(level.boss),
      });
      expect(result.won).toBe(true);
      // Replaying the found inputs on a fresh simulation reaches the exit too.
      const sim = createSim(level, hero);
      for (const input of result.inputs) step(sim, input);
      expect(sim.won).toBe(true);
    },
    level.boss ? BOSS_SEARCH : SEARCH,
  );

  it.runIf(Boolean(level.boss)).each(HEROES)(
    '%s can win the boss fight without taking a hit',
    (hero) => {
      // Every attack is telegraphed and dodgeable: the solver proves it.
      const sim = createSim(level, hero);
      const x = (level.boss?.arena[0] ?? 0) - 3;
      Object.assign(sim.hero, { x, y: 3 });
      sim.checkpoint = { x, y: 3 };
      // Dropped at the arena's door: any badge reader on the way has been read.
      sim.doorOpen = true;
      expect(solve(sim, { maxNodes: 300000 }).won).toBe(true);
    },
    BOSS_SEARCH,
  );

  it('has no two-tile walls (too high to jump, too low to hang from)', () => {
    const sim = createSim(level, 'kevin');
    /** @param {number} c @param {number} r */
    const solid = (c, r) => tileAt(sim, c, r) === TILE.SOLID;
    const walls = [];
    for (let c = 1; c < sim.w - 1; c++)
      for (let r = 2; r < sim.h - 2; r++) {
        // A ledge top at r + 1 with headroom…
        if (!solid(c, r) || solid(c, r + 1) || solid(c, r + 2)) continue;
        // …next to a floor exactly two tiles lower, with room to stand.
        for (const side of [-1, 1])
          if (
            solid(c + side, r - 2) &&
            tileAt(sim, c + side, r - 1) === TILE.EMPTY &&
            !solid(c + side, r)
          )
            walls.push(`${c},${r}`);
      }
    expect(walls).toEqual([]);
  });

  it(
    'hides a secret for each hero, on their own route',
    () => {
      const sim = createSim(level, 'kevin');
      const spots = sim.things.filter((t) => t.kind === 'secret');
      expect(spots.length).toBe(2);
      // Kévin's sits behind archive boxes that only his CRs knock down; Charline's is
      // the other one, up a ledge for her double jump.
      const sealed = spots.filter((spot) => sealedByBoxes(sim, spot));
      expect(sealed.length).toBe(1);
      const own = { kevin: sealed[0], charline: spots.find((s) => s !== sealed[0]) };
      for (const hero of HEROES) {
        const spot = own[hero];
        if (!spot) throw new Error('no secret');
        const found = solve(createSim(level, hero), {
          maxNodes: 40000,
          allowDamage: true,
          goal: { x: spot.x, y: spot.y, done: (x) => x.secrets > 0 },
        }).won;
        expect(found, hero).toBe(true);
      }
    },
    SEARCH,
  );

  it('leaves headroom above every lift at the top of its run', () => {
    // A rider is never pushed into a ceiling.
    const sim = createSim(level, 'kevin');
    for (const l of level.lifts ?? []) {
      const w = l.w ?? 2;
      for (let c = Math.floor(l.x); c <= Math.floor(l.x + w - 1e-6); c++)
        for (let r = Math.floor(l.top); r <= Math.floor(l.top + HERO.h); r++)
          expect(tileAt(sim, c, r), `lift ${l.x}: ${c},${r}`).not.toBe(TILE.SOLID);
    }
  });

  it('keeps every row the same width', () => {
    // Twelve rows at least: an open stage may rise higher (the rooftop's stairwell tower).
    expect(level.map.length).toBeGreaterThanOrEqual(12);
    expect(level.map.length === 12 || Boolean(level.open)).toBe(true);
    expect(new Set(level.map.map((r) => r.length)).size).toBe(1);
  });

  it('names every room, and is long enough to tell a story', () => {
    // One name per 20 tiles (the HUD shows it); seven rooms at least, each with its idea.
    expect(level.rooms.length).toBe(Math.ceil(level.map[0].length / ROOM_W));
    expect(level.rooms.length).toBeGreaterThanOrEqual(7);
  });

  it('spaces its Chronotime badges out', () => {
    // A badge before each lethal passage, not one per room: never two within a room's width.
    const xs = createSim(level, 'kevin')
      .things.filter((t) => t.kind === 'checkpoint')
      .map((t) => t.x)
      .sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++)
      expect(xs[i] - xs[i - 1], `badge at ${xs[i]}`).toBeGreaterThanOrEqual(ROOM_W);
  });

  it('lets a hero back at a badge (or the start) stand still safely', () => {
    // Out of reach of a printer's paper, a video call's invites, an intern's rush or a
    // vacuum's round: idle for 4 s after coming back (1.5 s of invulnerability), with
    // the traps at any phase, also in « Sans filet ».
    const IDLE = { left: false, right: false, up: false, down: false, jump: false, fire: false };
    const first = createSim(level, 'kevin');
    const spots = [
      { x: first.hero.x, y: first.hero.y, name: 'start' },
      ...first.things
        .filter((t) => t.kind === 'checkpoint')
        .map((t) => ({ x: t.x - HERO.w / 2, y: t.y, name: `badge at ${t.x}` })),
    ];
    for (const hero of HEROES)
      for (const hard of [false, true])
        for (const spot of spots)
          for (let delay = 0; delay < 3.2; delay += 0.8) {
            const sim = createSim(level, hero);
            if (hard) setHardcore(sim);
            sim.doorOpen = true;
            for (let i = 0; i < delay * 60; i++) step(sim, IDLE);
            Object.assign(sim.hero, { x: spot.x, y: spot.y, vx: 0, vy: 0, state: 'ground' });
            sim.hero.invuln = 1.5;
            const hearts = sim.hero.hearts;
            for (let i = 0; i < 240; i++) step(sim, IDLE);
            const why = `${hero}${hard ? ' (Sans filet)' : ''}, ${spot.name}, after ${delay} s`;
            expect(sim.hero.hearts, why).toBe(hearts);
            expect(sim.hero.state, why).not.toBe('dead');
          }
  });

  it('makes the first steps safe', () => {
    // Walking on from the start for a second never ends in a fall or a hit.
    for (const hero of HEROES) {
      const sim = createSim(level, hero);
      const hearts = sim.hero.hearts;
      for (let i = 0; i < 60; i++)
        step(sim, { left: false, right: true, up: false, down: false, jump: false, fire: false });
      expect(sim.hero.state, hero).not.toBe('dead');
      expect(sim.hero.hearts, hero).toBe(hearts);
    }
  });
});

/** Things that hurt or trip (DF-1's census): a run of slabs or cables counts once. */
const DANGERS = new Set([
  'loose',
  'panel',
  'bottle',
  'chair',
  'drawer',
  'sprinkler',
  'printer',
  'beamer',
  'colleague',
  'intern',
  'vacuum',
  'visio',
  'puddle',
]);

/**
 * Dangers per room up to half a room before a boss arena (the void of an open stage
 * is not counted).
 * @param {import('../src/data/levels/index.js').Level} level
 */
function dangersPerRoom(level) {
  const s = createSim(level, 'kevin');
  const end = level.boss ? level.boss.arena[0] - ROOM_W / 2 : s.w;
  let n = 0;
  for (const t of s.things)
    if (
      DANGERS.has(t.kind) &&
      t.x < end &&
      !(
        t.kind === 'loose' &&
        s.things.some((u) => u.kind === 'loose' && u.y0 === t.y0 && u.x === t.x - 1)
      )
    )
      n++;
  for (let r = 0; r < s.h; r++)
    for (let c = 1; c < Math.min(s.w, end); c++)
      if (tileAt(s, c, r) === TILE.HAZARD && tileAt(s, c - 1, r) !== TILE.HAZARD) n++;
  return n / Math.ceil(end / ROOM_W);
}

describe('the story’s difficulty curve', () => {
  it('keeps the rooftop, its finale, as trapped as the COPIL and within 10 % of T&S', () => {
    const story = LEVELS.slice(0, CAMPAIGN);
    const density = Object.fromEntries(story.map((l) => [l.id, dangersPerRoom(l)]));
    const finale = story[story.length - 1];
    expect(finale.id).toBe('rooftop');
    expect(density.rooftop).toBeGreaterThanOrEqual(density.copil - 1e-9);
    expect(density.rooftop).toBeGreaterThanOrEqual(density.ts * 0.9);
  });
});

describe('docs/ROOMS.md', () => {
  it('documents every room of every stage', () => {
    const doc = readFileSync(new URL('../docs/ROOMS.md', import.meta.url), 'utf8');
    for (const level of LEVELS) {
      // A section per stage, a table row per room, in the order of the map.
      const start = doc.indexOf(`(\`${level.id}\`)`);
      expect(start, level.id).toBeGreaterThan(0);
      const next = doc.indexOf('\n## ', start);
      const section = doc.slice(start, next < 0 ? undefined : next);
      level.rooms.forEach((name, i) => {
        const cell = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        expect(section, `${level.id} room ${i}`).toMatch(
          new RegExp(`\\|\\s*${i}\\s*\\|\\s*${cell}\\s*\\|`),
        );
      });
    }
  });
});

describe('the colleague in a call', () => {
  it('cannot be passed without throwing a CR', async () => {
    const sim = createSim(LCP7, 'kevin');
    sim.ammo = 0;
    sim.things = sim.things.filter((t) => t.kind !== 'ammo');
    expect(solve(sim, { maxNodes: 20000 }).won).toBe(false);
  });
});
