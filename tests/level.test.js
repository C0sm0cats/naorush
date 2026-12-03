import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CAMPAIGN, LEVELS, ROOM_W } from '../src/data/levels/index.js';
import { LCP7 } from '../src/data/levels/lcp7.js';
import { HERO, TILE, createSim, setHardcore, step, tileAt } from '../src/game/sim.js';
import { solve } from '../src/game/solver.js';
import { bot, slicePlan } from './kit/bot.js';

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

/**
 * DF-13: a room is a peak of a death map only above twice the stage's mean and at one
 * death per run or more, over three runs at least (below that, it is noise).
 * @param {number[]} deaths Deaths in each room, all runs together. @param {number} runs
 */
function peakRooms(deaths, runs) {
  if (runs < 3) return [];
  const mean = deaths.reduce((a, b) => a + b, 0) / deaths.length;
  return deaths.flatMap((d, room) => (d > 2 * mean && d / runs >= 1 ? [room] : []));
}

/**
 * The imperfect bot's deaths per run on a story stage, both heroes, room by room as
 * `node scripts/kit.js deaths --slice` plays it (same plan, options and seeds), the
 * duel left out (DF-12: the bot's fight budget is a known limit).
 * @param {import('../src/data/levels/index.js').Level} level @param {number} seeds
 */
function botDeathsPerRun(level, seeds) {
  let deaths = 0;
  for (const hero of HEROES) {
    const start = createSim(level, hero);
    const plan = solve(start, { maxNodes: level.boss ? 500000 : 200000 });
    expect(plan.won, `${level.id}, ${hero}`).toBe(true);
    const arena = level.boss ? Math.floor(level.boss.arena[0] / ROOM_W) : Infinity;
    const slices = slicePlan(start, plan.inputs).filter((sl) => sl.room < arena);
    for (let k = 0; k < seeds; k++)
      for (const sl of slices) {
        const s = structuredClone(sl.start);
        const before = s.deaths;
        const r = bot(s, {
          reaction: 0.12,
          jitter: 2,
          maxNodes: 60000,
          searchBudget: 150000,
          maxRetries: 8,
          seed: 1 + k * 1000 + sl.room,
          maxTime: 120,
          plan: sl.inputs,
          goal: sl.goal,
        });
        deaths += r.deaths - before;
      }
  }
  return deaths / (seeds * HEROES.length);
}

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

  // DF-12, slow (the roof alone takes half an hour): NAO_CURVE=1 npx vitest run tests/level.test.js -t curve
  it.runIf(Boolean(process.env.NAO_CURVE))(
    'keeps the story’s curve progressive: the bot’s deaths per run never fall by more than 30 % from one stage to the next',
    () => {
      const story = LEVELS.slice(0, CAMPAIGN);
      // Under a death per run, the difference is noise (DF-13): count it as one.
      const curve = story.map((level) => Math.max(1, botDeathsPerRun(level, 3)));
      for (let i = 1; i < curve.length; i++)
        expect(
          curve[i],
          `${story[i - 1].id} → ${story[i].id}: ${curve.join(' · ')}`,
        ).toBeGreaterThanOrEqual(curve[i - 1] * 0.7);
    },
    4 * 3600_000,
  );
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
