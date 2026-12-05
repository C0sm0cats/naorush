import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Camera } from '../src/app/camera.js';
import { CAMPAIGN, LEVELS, ROOM_W } from '../src/data/levels/index.js';
import { LCP7 } from '../src/data/levels/lcp7.js';
import { HERO, HERO_STATS, TILE, createSim, setHardcore, step, tileAt } from '../src/game/sim.js';
import { solve } from '../src/game/solver.js';
import { peakRooms } from './kit/index.js';
import { SCREENS, followFocus } from './kit/witness.js';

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

  it('never lands a hero stepping off a lift top onto a danger', () => {
    // QA-3: walking off a deck at the top of its run, towards the ledge it serves, ends
    // on that ledge or on a safe step below it, never in live cables. Only the sides with
    // a ledge level with the top (or one tile under it) within three tiles count: a deck
    // over the void or over a cable pit is a jump by design.
    const IDLE = { left: false, right: false, up: false, down: false, jump: false, fire: false };
    const probe = createSim(level, 'kevin');
    /** @type {number[]} */
    const floors = [TILE.SOLID, TILE.LOOSE, TILE.CRATE, TILE.HAZARD];
    /** @type {number[]} */
    const walls = [TILE.SOLID, TILE.CRATE];
    (level.lifts ?? []).forEach((l, li) => {
      const w = l.w ?? 2;
      const top = Math.max(l.y, l.top);
      const period = l.period ?? 5;
      // The deck rides from y to top and back (a cosine): it peaks at half a period.
      const peak = top === l.top ? period / 2 : 0;
      for (const dir of [-1, 1]) {
        const first = dir > 0 ? Math.ceil(l.x + w - 1e-6) : Math.floor(l.x) - 1;
        const cols = [0, 1, 2].map((i) => first + i * dir);
        const ledge = cols.some((c) =>
          [Math.floor(top) - 1, Math.floor(top) - 2].some(
            (r) => floors.includes(tileAt(probe, c, r)) && !walls.includes(tileAt(probe, c, r + 1)),
          ),
        );
        if (!ledge) continue;
        const tag = `lift ${l.x} (top ${top}), stepping ${dir > 0 ? 'right' : 'left'}`;
        for (const c of cols)
          for (let r = Math.floor(top) - 2; r <= Math.floor(top) + 1; r++)
            expect(tileAt(probe, c, r), `${tag}: cables at ${c},${r}`).not.toBe(TILE.HAZARD);
        for (const hero of HEROES)
          for (const early of [0, 0.25, 0.5]) {
            const sim = createSim(level, hero);
            sim.doorOpen = true;
            while (sim.time < peak + 2 * period - early - 1 / 120) step(sim, IDLE);
            const deck = sim.things.filter((t) => t.kind === 'lift')[li];
            Object.assign(sim.hero, {
              x: dir > 0 ? deck.x + w - HERO.w - 0.05 : deck.x + 0.05,
              y: deck.y,
              vx: 0,
              vy: 0,
              state: 'ground',
              invuln: 0,
            });
            sim.onLift = deck;
            const hearts = sim.hero.hearts;
            // Walk off until back on a floor (a deck that left before the ledge rides on).
            for (let i = 0; i < 120 && (sim.onLift || sim.hero.state !== 'ground'); i++)
              step(sim, { ...IDLE, left: dir < 0, right: dir > 0 });
            const why = `${tag}, ${hero}, ${early} s before the top`;
            expect(sim.deaths, why).toBe(0);
            expect(sim.hero.hearts, why).toBe(hearts);
          }
      }
    });
  });

  it('lets a hero walk onto a lift resting level with the ledge it docks at', () => {
    // JN-9: a deck at either end of its run beside a ledge at its height (touching it or one
    // tile off) looks like a bridge: walking on from the ledge's edge ends riding it, never
    // dropped through the gap into the cables.
    const IDLE = { left: false, right: false, up: false, down: false, jump: false, fire: false };
    const probe = createSim(level, 'kevin');
    /** @type {number[]} */
    const floors = [TILE.SOLID, TILE.LOOSE, TILE.CRATE];
    /** @type {number[]} */
    const walls = [TILE.SOLID, TILE.CRATE];
    (level.lifts ?? []).forEach((l, li) => {
      const w = l.w ?? 2;
      const period = l.period ?? 5;
      for (const [end, at] of [
        [l.y, 0],
        [l.top, period / 2],
      ]) {
        if (!Number.isInteger(end)) continue;
        for (const side of [-1, 1]) {
          // Only a deck over a gap: one resting on a floor is walked under harmlessly.
          const near = Math.floor(side > 0 ? l.x + w - 1e-6 : l.x);
          if (floors.includes(tileAt(probe, near, end - 1))) continue;
          const first = side > 0 ? Math.ceil(l.x + w - 1e-6) : Math.floor(l.x) - 1;
          const c = [first, first + side].find(
            (k, i) =>
              !walls.includes(tileAt(probe, first, end)) &&
              (i === 0 || !floors.includes(tileAt(probe, first, end - 1))) &&
              floors.includes(tileAt(probe, k, end - 1)) &&
              !walls.includes(tileAt(probe, k, end)) &&
              !walls.includes(tileAt(probe, k, end + 1)),
          );
          if (c === undefined) continue;
          for (const hero of HEROES) {
            const sim = createSim(level, hero);
            sim.doorOpen = true;
            while (sim.time < at + 2 * period - 1 / 120) step(sim, IDLE);
            const deck = sim.things.filter((t) => t.kind === 'lift')[li];
            Object.assign(sim.hero, {
              x: side > 0 ? c + 0.02 : c + 1 - HERO.w - 0.02,
              y: end,
              vx: 0,
              vy: 0,
              state: 'ground',
              invuln: 0,
            });
            sim.onLift = null;
            for (let i = 0; i < 90 && sim.onLift !== deck && !sim.deaths; i++)
              step(sim, { ...IDLE, left: side > 0, right: side < 0 });
            const why = `lift ${l.x} at ${end}, from the ledge at x ${c}, ${hero}`;
            expect(sim.deaths, why).toBe(0);
            expect(sim.onLift === deck && sim.hero.state === 'ground', why).toBe(true);
          }
        }
      }
    });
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

describe('death maps', () => {
  it('calls a peak only above twice the mean and one death per run', () => {
    // LCP7 for Charline at the 12th round: 4 deaths in 3 runs, no room at one a run.
    expect(peakRooms([0, 1, 0, 2, 0, 0, 1, 0, 0, 0, 0, 0], 3)).toEqual([]);
    // The T&S cable pit at the 13th round: 30 deaths in 2 runs, but two runs prove nothing.
    expect(peakRooms([0, 30, 0, 1, 0, 0, 0, 0, 0, 0], 2)).toEqual([]);
    expect(peakRooms([0, 30, 0, 1, 0, 0, 0, 0, 0, 0], 3)).toEqual([1]);
    // Twice the mean is not enough at a death every other run…
    expect(peakRooms([0, 0, 0, 0, 0, 2, 0, 0, 0, 0], 4)).toEqual([]);
    // …nor one death a run in a stage where every room kills as much.
    expect(peakRooms([3, 3, 3, 4, 3], 3)).toEqual([]);
  });
  // The story's curve for a clumsy player (DF-16): tests/deathmap.test.js.
});

describe('every stage', () => {
  it.each(LEVELS)('$id leaves a second of free running after every badge', (level) => {
    // JN-7, NV-8: back at a badge, running straight on for a second (about six tiles)
    // never ends in cables, the void or a hit, with the traps at any phase. A low wall
    // that stops the run counts as safe, and so does a drop onto a floor or a ledge.
    const IDLE = { left: false, right: false, up: false, down: false, jump: false, fire: false };
    const badges = createSim(level, 'kevin').things.filter((t) => t.kind === 'checkpoint');
    expect(badges.length).toBeGreaterThan(1);
    for (const hero of HEROES)
      for (const badge of badges)
        for (let delay = 0; delay < 4; delay += 0.4) {
          const sim = createSim(level, hero);
          sim.doorOpen = true;
          for (let i = 0; i < delay * 60; i++) step(sim, IDLE);
          // As a respawn leaves the hero: on the badge, briefly invulnerable to knocks.
          Object.assign(sim.hero, {
            x: badge.x - HERO.w / 2,
            y: badge.y,
            vx: 0,
            vy: 0,
            state: 'ground',
            invuln: 1.5,
          });
          const hearts = sim.hero.hearts;
          for (let i = 0; i < 60; i++) step(sim, { ...IDLE, right: true });
          // A run that ends in mid-air has to land (or catch a ledge) safely: cables at
          // the bottom of a pit only kill on arrival.
          for (let i = 0; i < 180 && sim.hero.state === 'air'; i++) step(sim, IDLE);
          const why = `${hero}, badge at ${badge.x}, after ${delay.toFixed(1)} s`;
          expect(sim.deaths, why).toBe(0);
          // Not on its way down into the void either (it takes a while to send you back).
          if (level.open) expect(sim.hero.y, why).toBeGreaterThan(badge.y - 1);
          expect(sim.hero.hearts, why).toBe(hearts);
        }
  });
});

describe('the rooftop’s void and cables (DF-14)', () => {
  const ROOF = /** @type {import('../src/data/levels/index.js').Level} */ (
    LEVELS.find((l) => l.id === 'rooftop')
  );
  const IDLE = { left: false, right: false, up: false, down: false, jump: false, fire: false };
  const roomX = (/** @type {string} */ name) => ROOF.rooms.indexOf(name) * ROOM_W;
  /** A column open down to the foot of the map: the void. @param {number} c */
  const isVoid = (/** @type {import('../src/game/sim.js').Sim} */ s, /** @type {number} */ c) =>
    [0, 1, 2].every((r) => tileAt(s, c, r) !== TILE.SOLID);

  it.each([
    // The Panneaux solaires clim is a tile lower: fewer jumps bump it.
    ['Sortie de secours', 20],
    ['Panneaux solaires', 8],
  ])(
    '%s: a jump that bumps the clim behind the cables drops onto a floor, never back into them',
    (name, least) => {
      // Kévin died there 4 times a run (tour 14): a short or low jump over the cable strip
      // hit the clim's face and slid down into the cables. A floor tile now parts them
      // (dying jumps from x 23 to the rim: Kévin 199 → 166 of 704, Charline 222 → 160;
      // those that bump the clim: 66 and 94 died, now none). Same at the Panneaux solaires
      // (tour 15: Charline died at x 161.8 in 2 of 3 runs).
      const probe = createSim(ROOF, 'kevin');
      const x0 = roomX(String(name));
      const cable = Array.from({ length: ROOM_W }, (_, i) => x0 + i).find(
        (c) => tileAt(probe, c, 2) === TILE.HAZARD,
      );
      if (cable === undefined) throw new Error(`no cable strip at the ${name}`);
      for (const hero of HEROES) {
        let bumps = 0;
        for (let x = cable - 5; x <= cable - HERO.w - 0.03; x += 0.05)
          for (const press of [2, 4, 6, 8, 10, 12, 16, 30]) {
            const s = createSim(ROOF, hero);
            Object.assign(s.hero, {
              x,
              y: 3,
              vx: HERO_STATS[hero].run,
              state: 'ground',
              facing: 1,
              invuln: 0,
            });
            let bumped = false;
            for (let i = 0; i < 90; i++) {
              step(s, { ...IDLE, right: true, jump: i < press });
              if (s.hero.state === 'air' && s.hero.vx === 0) bumped = true;
              if (s.deaths || (i > press && s.hero.state === 'ground')) break;
            }
            if (!bumped) continue;
            bumps++;
            expect(s.deaths, `${hero}, jump from x ${x.toFixed(2)}, ${press} frames`).toBe(0);
          }
        expect(bumps, hero).toBeGreaterThan(Number(least));
      }
    },
  );

  it.each([
    // Under the lift that docks at a rim, a floor one tile down instead of the void or
    // the cables (tour 14, kit.js deaths --slice, 3 runs): rooftop Terrasse haute, Kévin
    // 5.0 → 1.7 deaths a run; Séminaire Scène and Intercontrat Escalier des étagères (DF-9,
    // DF-15) after GP-9.
    ['rooftop', 77],
    ['seminaire', 130],
    ['intercontrat', 86],
    ['ts', 30],
  ])('%s: missing the lift at x %d drops into a shallow well, never a death (IN-24)', (id, x) => {
    const level = /** @type {import('../src/data/levels/index.js').Level} */ (
      LEVELS.find((l) => l.id === id)
    );
    const lift = /** @type {NonNullable<typeof level.lifts>[number]} */ (
      level.lifts?.find((l) => l.x === x)
    );
    const period = lift.period ?? 5;
    for (const hero of HEROES)
      for (let t = 0; t < period; t += 0.1) {
        const s = createSim(level, hero);
        s.doorOpen = true;
        while (s.time < t) step(s, IDLE);
        Object.assign(s.hero, { x: lift.x - HERO.w - 0.05, y: lift.y, vx: 0, state: 'ground' });
        // Walks off the rim, then lets go: on the deck or in the well.
        for (let i = 0; i < 30 && s.hero.state === 'ground' && !s.onLift; i++)
          step(s, { ...IDLE, right: true });
        for (let i = 0; i < 90 && s.hero.state !== 'ground'; i++) step(s, IDLE);
        const why = `${hero}, ${t.toFixed(1)} s into the lift's run`;
        expect(s.deaths, why).toBe(0);
        expect(s.hero.y, why).toBeGreaterThanOrEqual(lift.y - 1);
        if (s.onLift) continue;
        // From the well, a jump back to the left lands on the rim.
        for (let i = 0; i < 60; i++) step(s, { ...IDLE, left: i < 20, jump: i < 12 });
        expect(s.deaths, why).toBe(0);
        expect(s.hero.y, why).toBe(lift.y);
        expect(s.hero.x, why).toBeLessThan(lift.x);
      }
  });

  it.each([
    // The roof's three peak rooms (tour 15, kit.js deaths --slice, 3 runs): a slip there
    // now costs a step, not a life. Toiture technique: the hidden trap at the rim gives
    // onto a well, and the first clim stands right behind it (Kévin 2.67 deaths a run
    // there); Allée des parasols: a well below the middle lift too, shifted a tile to the
    // side the heroes fall from (both heroes 1.33: falls at x 80.9 to 85.2), never under
    // the lift's right edge: from there Kévin's plan leapt to the next lift and the bot
    // fell 5.67 times a run; and one below the last lift, which docks at the badge's
    // ledge (Kévin's falls at x 84.3 to 88.4: 3.67 a run without it, none with it);
    // Panneaux solaires: both islands give onto a step (Charline 1.0, then 1.67 with
    // the first one alone: falls at x 174.8 to 175.1).
    ['Toiture technique: the hidden trap', 43.2, 3],
    ['Allée des parasols: below the middle lift', 82.2, 4.5],
    ['Allée des parasols: short of the middle lift', 81.1, 4.5],
    ['Allée des parasols: below the last lift', 87.4, 4.5],
    ['Panneaux solaires: the first island', 170.4, 3],
    ['Panneaux solaires: the second island', 174.4, 3],
  ])('%s lands a hero on a step, alive (DF-14)', (_, x, y) => {
    for (const hero of HEROES) {
      const s = createSim(ROOF, hero);
      s.doorOpen = true;
      Object.assign(s.hero, { x, y, vx: 0, vy: 0, state: y === 3 ? 'ground' : 'air' });
      // Long enough for a tile to give way and for the middle lift to pass by.
      for (let i = 0; i < 300; i++) step(s, IDLE);
      expect(s.deaths, hero).toBe(0);
      if (!s.onLift) expect(s.hero.y, hero).toBe(2);
    }
  });

  it('Héliport: a leap off the bridge mostly lands on the roof, a single cable tile after it', () => {
    // Charline died 1.67 times a run at the reception (x 194.5–195.4) once the roof's plan
    // changed (tour 15): two cable tiles caught the usual leap. Now the roof first, then
    // one tile of cables: leaps from x 190–193.4 that die, Kévin 273 → 95 of 634,
    // Charline 252 → 108 of 655.
    const x0 = roomX('Héliport');
    const probe = createSim(ROOF, 'kevin');
    const cables = Array.from({ length: ROOM_W }, (_, i) => x0 + i).filter(
      (c) => tileAt(probe, c, 2) === TILE.HAZARD,
    );
    expect(cables.length).toBe(1);
    for (const hero of HEROES) {
      let leaps = 0;
      let deaths = 0;
      for (let x = 190; x <= 193.4; x += 0.1)
        for (const press of [0, 2, 4, 8, 12, 20])
          for (const hold of [10, 20, 40, 90]) {
            const s = createSim(ROOF, hero);
            s.doorOpen = true;
            Object.assign(s.hero, {
              x,
              y: 8,
              vx: HERO_STATS[hero].run,
              state: 'ground',
              facing: 1,
              invuln: 0,
            });
            let left = false;
            for (let i = 0; i < 150; i++) {
              step(s, { ...IDLE, right: i < hold, jump: i < press && s.hero.x > 192.6 });
              if (s.hero.state === 'air') left = true;
              if (s.deaths || (left && s.hero.state === 'ground')) break;
            }
            if (!left) continue;
            leaps++;
            if (s.deaths) deaths++;
          }
      expect(deaths / leaps, `${hero}: ${deaths} of ${leaps}`).toBeLessThan(0.2);
    }
  });

  it('Toit végétalisé: no sprinkler sprays the rim of a gap', () => {
    // A spray on the landing edge knocked Charline back into the gap she had just
    // cleared (tour 14). The heads hang over solid roof, two tiles off any gap (water hits
    // on jumps across the garden's gaps: 648 → 393 for Kévin, 660 → 462 for Charline).
    const s = createSim(ROOF, 'kevin');
    const x0 = roomX('Toit végétalisé');
    const heads = s.things.filter((t) => t.kind === 'sprinkler' && t.x >= x0 && t.x < x0 + ROOM_W);
    expect(heads.length).toBe(3);
    for (const t of heads) {
      const c = Math.floor(t.x);
      expect(isVoid(s, c), `sprinkler x ${t.x}`).toBe(false);
      for (const d of [-1, 1]) expect(isVoid(s, c + d), `sprinkler x ${t.x}`).toBe(false);
    }
  });
});

describe('a notch harder before the roof (DF-16)', () => {
  // The story's curve fell after the parking (LCP7 0.05 deaths a run, COPIL Kévin 0.1,
  // 20 runs, tour 15): one known danger combined in each, warned and shown safe before.
  const IDLE = { left: false, right: false, up: false, down: false, jump: false, fire: false };
  const stage = (/** @type {string} */ id) =>
    /** @type {import('../src/data/levels/index.js').Level} */ (LEVELS.find((l) => l.id === id));

  it('LCP7, Couloir technique: under the sprinklers the first pair of tiles drops a step, the second gives onto cables', () => {
    // Learn, then test, in one corridor: fragile tiles over cables are first met in the
    // Open space (room 3), the sprinklers on the parking. With both pairs over cables the
    // bot died 0.9 times a run there, 4 of 9 below the bottom of the frame: one pair only.
    const x0 = LCP7.rooms.indexOf('Couloir technique') * ROOM_W;
    const probe = createSim(LCP7, 'kevin');
    const tiles = probe.things.filter((t) => t.kind === 'loose' && t.x >= x0 && t.x < x0 + ROOM_W);
    expect(tiles.length).toBe(4);
    for (const hero of HEROES)
      tiles.forEach((t, i) => {
        const s = createSim(LCP7, hero);
        Object.assign(s.hero, { x: Math.floor(t.x) + 0.2, y: 3, vx: 0, state: 'ground' });
        for (let k = 0; k < 120 && !s.deaths; k++) step(s, IDLE);
        const why = `${hero}, tile x ${t.x}`;
        expect(s.deaths, why).toBe(i < 2 ? 0 : 1);
        if (i < 2) expect(s.hero.y, why).toBe(2);
      });
    const badge = probe.things.find(
      (t) => t.kind === 'checkpoint' && t.x > x0 - ROOM_W / 2 && t.x < x0,
    );
    expect(badge, 'a badge just before the corridor').toBeDefined();
  });

  it('COPIL, Reprographie: Kévin clears the three-tile cable pit running, never from a standstill', () => {
    const copil = stage('copil');
    const x0 = copil.rooms.indexOf('Reprographie') * ROOM_W;
    const probe = createSim(copil, 'kevin');
    const pit = Array.from({ length: ROOM_W }, (_, i) => x0 + i).filter(
      (c) => tileAt(probe, c, 1) === TILE.HAZARD,
    );
    expect(pit.length).toBe(3);
    const rim = pit[0] - HERO.w - 0.05;
    /** @param {'kevin'|'charline'} hero @param {number} from @param {boolean} twice */
    const leap = (hero, from, twice) => {
      const s = createSim(copil, hero);
      // The chair at the rim rolls away in play: out of the way here.
      s.things = s.things.filter((t) => t.kind !== 'chair');
      Object.assign(s.hero, { x: from, y: 3, vx: 0, state: 'ground', facing: 1 });
      let i = 0;
      while (s.hero.x < rim && i++ < 120) step(s, { ...IDLE, right: true });
      for (let j = 0; j < 120 && !s.deaths; j++) {
        step(s, { ...IDLE, right: true, jump: j < 14 || (twice && j > 20 && j < 34) });
        if (j > 2 && s.hero.state === 'ground') break;
      }
      return s;
    };
    const running = leap('kevin', rim - 4, false);
    expect(running.deaths).toBe(0);
    expect(running.hero.x).toBeGreaterThan(pit[2] + 1 - HERO.w);
    expect(leap('kevin', rim, false).deaths).toBe(1);
    const charline = leap('charline', rim, true);
    expect(charline.deaths).toBe(0);
    expect(charline.hero.x).toBeGreaterThan(pit[2] + 1 - HERO.w);
  });
});

describe('the parking, a tutorial that forgives (JN-20, DF-17)', () => {
  // The clumsy bot died 1.9 times a run on the parking against 0.25 on LCP7 (f57c5b6): most
  // were steps off a rim a beat late (the red car, the first cable pit, the Passerelle's
  // stones, the Gaine technique's three decks). Each lesson stays, its first meeting gentler.
  const IDLE = { left: false, right: false, up: false, down: false, jump: false, fire: false };
  const parking = /** @type {import('../src/data/levels/index.js').Level} */ (
    LEVELS.find((l) => l.id === 'parking')
  );
  const probe = createSim(parking, 'kevin');
  const x0 = parking.rooms.indexOf('Places visiteurs') * ROOM_W;
  // The two cars of the room, red car then van: runs of car blocks (`Q`) on the floor.
  const floorRow = parking.map[parking.map.length - 1 - 3];
  const cars = Array.from({ length: ROOM_W }, (_, i) => x0 + i)
    .filter((c) => floorRow[c] === 'Q')
    .reduce((runs, c) => {
      const last = runs[runs.length - 1];
      if (last && last[1] === c - 1) last[1] = c;
      else runs.push([c, c]);
      return runs;
    }, /** @type {Array<[number, number]>} */ ([]));

  it('Places visiteurs: Kévin and Charline reach the van from any take-off between x 44 and 45', () => {
    // JN-20: from the red car, a take-off at x 44.4 bumped into the van's back and dropped
    // into the cables; 44.6 made it. The van stands a tile closer: any take-off in the last
    // tile of the car, or just past its rim, lands on its roof.
    expect(cars.length).toBe(2);
    const [car, van] = cars;
    const rim = car[1] + 1;
    for (const hero of HEROES)
      for (let k = 0; k <= 10; k++) {
        const from = rim - 1 + k / 10;
        const s = createSim(parking, hero);
        Object.assign(s.hero, { x: car[0], y: 4, vx: 0, vy: 0, state: 'ground', facing: 1 });
        let i = 0;
        while (s.hero.x < from && i++ < 120) step(s, { ...IDLE, right: true });
        let landed = false;
        for (let j = 0; j < 120 && !s.deaths && !landed; j++) {
          step(s, { ...IDLE, right: true, jump: j < 30 });
          landed = j > 2 && s.hero.state === 'ground';
        }
        const why = `${hero}, take-off at x ${from.toFixed(1)}: ${s.hero.x.toFixed(2)}, ${s.hero.y.toFixed(2)}`;
        expect(s.deaths, why).toBe(0);
        expect(s.hero.y, why).toBe(4);
        expect(s.hero.x + HERO.w, why).toBeGreaterThan(van[0]);
      }
  });

  it('Places visiteurs: stepping off the red car without jumping lands on the floor, a tile down', () => {
    // Nine of the clumsy bot's 38 deaths: a step off the car's rim, a beat late, into the
    // cables between the cars. Cables are the first pit's lesson; here the floor is whole
    // (a dip beside a car would make a two-tile wall).
    const [car, van] = cars;
    for (let c = car[1] + 1; c < van[0]; c++) expect(tileAt(probe, c, 2), `${c}`).toBe(TILE.SOLID);
    for (const hero of HEROES) {
      const s = createSim(parking, hero);
      Object.assign(s.hero, { x: car[1] - 0.5, y: 4, vx: 0, vy: 0, state: 'ground', facing: 1 });
      for (let i = 0; i < 90 && !s.deaths; i++) step(s, { ...IDLE, right: i < 20 });
      expect(s.deaths, hero).toBe(0);
      expect(s.hero.state, hero).toBe('ground');
      expect(s.hero.y, hero).toBe(3);
    }
  });

  it('keeps every lesson: cables in the first pit, under the Passerelle and the Gaine technique', () => {
    // Softer, never emptied: each of these rooms still has live cables to jump over.
    for (const name of ['Allée des archives', 'Passerelle', 'Gaine technique']) {
      const a = parking.rooms.indexOf(name) * ROOM_W;
      const cables = Array.from({ length: ROOM_W }, (_, i) => a + i).filter((c) =>
        [1, 2].some((r) => tileAt(probe, c, r) === TILE.HAZARD),
      );
      expect(cables.length, name).toBeGreaterThan(0);
    }
    const gaine = parking.rooms.indexOf('Gaine technique');
    const decks = (parking.lifts ?? []).filter((l) => Math.floor(l.x / ROOM_W) === gaine);
    expect(decks.length).toBe(2);
    // One deck up while the other comes down, side by side: a step across, never a leap.
    expect(decks[0].x + (decks[0].w ?? 2)).toBe(decks[1].x);
    expect(decks[0].y).toBe(decks[1].top);
  });

  it('LCP7, Espace Business: a notch up, the parking’s cable pit two tiles wide, cleared running', () => {
    // With the parking at 0.45 deaths a run, LCP7 (0.25) had to rise past 0.9 × that: the
    // cable pit the parking teaches, wider, after the Cafétéria's badge (0.55 a run).
    const x0 = LCP7.rooms.indexOf('Espace Business') * ROOM_W;
    const lcp7 = createSim(LCP7, 'kevin');
    const pit = Array.from({ length: ROOM_W }, (_, i) => x0 + i).filter(
      (c) => tileAt(lcp7, c, 1) === TILE.HAZARD,
    );
    expect(pit.length).toBe(2);
    expect(pit[1] - pit[0]).toBe(1);
    const badge = lcp7.things.filter((t) => t.kind === 'checkpoint' && t.x < pit[0]).pop();
    expect(badge && pit[0] - badge.x, 'a badge a room or so before').toBeLessThan(2 * ROOM_W);
    for (const hero of HEROES) {
      const s = createSim(LCP7, hero);
      Object.assign(s.hero, { x: pit[0] - 5, y: 3, vx: 0, state: 'ground', facing: 1 });
      for (let i = 0; i < 120 && s.hero.x < pit[0] - HERO.w - 0.3; i++)
        step(s, { ...IDLE, right: true });
      for (let j = 0; j < 90 && !s.deaths; j++) {
        step(s, { ...IDLE, right: true, jump: j < 14 });
        if (j > 2 && s.hero.state === 'ground') break;
      }
      expect(s.deaths, hero).toBe(0);
      expect(s.hero.x, hero).toBeGreaterThan(pit[1] + 1 - HERO.w);
    }
  });
});

describe('a hero in front of the scenery (JN-15)', () => {
  it('COPIL, Salle Erdre: the glass block never hides more than a quarter of a hero leaning on it', () => {
    // Every solid tile is built out to z 1.4, in front of the hero (z 0 to 0.3): a block
    // that a hero walks into, right of the hero, hides their front half when the camera
    // looks ahead. The 3-tile glass cabinet hid 40 % of the hero on a PC, 20 % on a phone,
    // while the vacuum hit them (tour 14, joueur naïf): one tile high, 20 % and 11 %.
    const FRONT = 1.4;
    const level = /** @type {import('../src/data/levels/index.js').Level} */ (
      LEVELS.find((l) => l.id === 'copil')
    );
    /** @type {number[]} */
    const solid = [TILE.SOLID, TILE.CRATE];
    /** Share of the hero's front that solid tiles hide from the eye. */
    const hidden = (
      /** @type {import('../src/game/sim.js').Sim} */ s,
      /** @type {number[]} */ eye,
    ) => {
      let k = 0;
      for (let i = 0; i <= 4; i++)
        for (let j = 0; j <= 8; j++) {
          const px = s.hero.x + (HERO.w * i) / 4;
          const py = s.hero.y + (HERO.h * j) / 8;
          const t = (FRONT - 0.3) / (eye[2] - 0.3);
          for (let u = 0; u <= 20; u++) {
            const x = px + (t * (eye[0] - px) * u) / 20;
            const y = py + (t * (eye[1] - py) * u) / 20;
            if (solid.includes(tileAt(s, Math.floor(x), Math.floor(y)))) {
              k++;
              break;
            }
          }
        }
      return k / 45;
    };
    for (const hero of HEROES) {
      const s = createSim(level, hero);
      s.assist = true;
      // Past the table, walking into the glass block, leaning on it, then back a little.
      Object.assign(s.hero, { x: 13, y: 3, vx: 0, vy: 0, state: 'ground' });
      const cams = Object.values(SCREENS).map((sc) => ({ ...sc, cam: new Camera() }));
      for (const c of cams) c.cam.snap(s.hero.x, s.hero.y + 3);
      for (let f = 0; f < 360; f++) {
        step(s, {
          left: f >= 300,
          right: f < 300,
          up: false,
          down: false,
          jump: false,
          fire: false,
        });
        for (const c of cams) {
          const out = c.cam.update(1 / 60, c.aspect, followFocus(s, c.lift, c.aspect), {
            w: s.w,
            h: s.h,
            sky: 0,
          });
          expect(hidden(s, out.eye), `${hero} at x ${s.hero.x.toFixed(2)}`).toBeLessThanOrEqual(
            0.25,
          );
        }
      }
    }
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
