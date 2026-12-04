import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/data/levels/index.js';
import { HERO, TILE, createSim, step, tileAt } from '../src/game/sim.js';
import { IDLE as STILL, fill, input, room, run, sim } from './mechanics-kit.js';

const HEROES = /** @type {const} */ (['kevin', 'charline']);
const IDLE = { left: false, right: false, up: false, down: false, jump: false, fire: false };
/** @type {number[]} */
const FLOORS = [TILE.SOLID, TILE.LOOSE, TILE.CRATE];
/** @type {number[]} */
const WALLS = [TILE.SOLID, TILE.CRATE];
/** From a quarter of a second before the deck comes to rest to a quarter after it leaves. */
const OFFSETS = [-0.25, -0.2, -0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15, 0.2, 0.25];

/**
 * Every ledge a lift docks at, one end of its run (as JN-9 of tests/level.test.js finds them):
 * a deck over a gap, beside a floor at the deck's resting height, touching it or one tile off.
 * @param {import('../src/game/world.js').LevelDef} level
 */
function docks(level) {
  const probe = createSim(level, 'kevin');
  /** @type {{li: number, x: number, end: number, at: number, side: number, c: number}[]} */
  const out = [];
  (level.lifts ?? []).forEach((l, li) => {
    const w = l.w ?? 2;
    const period = l.period ?? 5;
    for (const [end, at] of [
      [l.y, 0],
      [l.top, period / 2],
    ]) {
      if (!Number.isInteger(end)) continue;
      for (const side of [-1, 1]) {
        const near = Math.floor(side > 0 ? l.x + w - 1e-6 : l.x);
        if (FLOORS.includes(tileAt(probe, near, end - 1))) continue;
        const first = side > 0 ? Math.ceil(l.x + w - 1e-6) : Math.floor(l.x) - 1;
        const c = [first, first + side].find(
          (k, i) =>
            !WALLS.includes(tileAt(probe, first, end)) &&
            (i === 0 || !FLOORS.includes(tileAt(probe, first, end - 1))) &&
            FLOORS.includes(tileAt(probe, k, end - 1)) &&
            !WALLS.includes(tileAt(probe, k, end)) &&
            !WALLS.includes(tileAt(probe, k, end + 1)),
        );
        if (c !== undefined) out.push({ li, x: l.x, end, at, side, c });
      }
    }
  });
  return out;
}

describe('lifts', () => {
  it('lets a hero walk onto a lift near its rest, 0.25 s either side', () => {
    // GP-9: a deck a few hundredths of a tile off its resting height still reads as level
    // with the ledge it docks at: walking on from the ledge's edge ends riding it, never
    // dropped past it into the cables or the void.
    const bad = [];
    let tries = 0;
    for (const level of LEVELS)
      for (const d of docks(level))
        for (const hero of HEROES)
          for (const off of OFFSETS) {
            const period = level.lifts?.[d.li].period ?? 5;
            const sim = createSim(level, hero);
            sim.doorOpen = true;
            while (sim.time < d.at + 2 * period + off - 1 / 120) step(sim, IDLE);
            const deck = sim.things.filter((t) => t.kind === 'lift')[d.li];
            Object.assign(sim.hero, {
              x: d.side > 0 ? d.c + 0.02 : d.c + 1 - HERO.w - 0.02,
              y: d.end,
              vx: 0,
              vy: 0,
              state: 'ground',
              invuln: 0,
            });
            sim.onLift = null;
            for (let i = 0; i < 90 && sim.onLift !== deck && !sim.deaths; i++)
              step(sim, { ...IDLE, left: d.side > 0, right: d.side < 0 });
            tries++;
            if (sim.deaths || sim.onLift !== deck)
              bad.push(`${level.id} lift ${d.x} at ${d.end} from x ${d.c}, ${hero}, ${off} s`);
          }
    expect(tries).toBeGreaterThan(200);
    expect(bad, `${bad.length} of ${tries} walk-ons`).toEqual([]);
  });

  it('steps onto a deck up to half a tile above the feet, never higher, never onto a block', () => {
    // GP-9 makes a deck near its rest a step, not a magic stair: a still deck 0.4 above the
    // floor is walked onto, one 0.6 above is walked under, and a fixed block is never climbed.
    for (const [deck, rides] of /** @type {const} */ ([
      [3.4, true],
      [3.6, false],
    ])) {
      const s = sim(room(16, [['S', 2, 3]], { lifts: [{ x: 6, y: deck, top: deck, w: 2 }] }));
      run(s, input({ right: true }), 40);
      expect(Boolean(s.onLift), `deck at ${deck}`).toBe(rides);
      expect(s.hero.y, `deck at ${deck}`).toBeCloseTo(rides ? deck : 3, 6);
    }
    const s = sim(room(16, [['S', 2, 3], ...fill('#', 6, 6, 3, 3)]));
    run(s, input({ right: true }), 60);
    expect(s.hero.y).toBe(3);
  });

  it('never lifts a hero standing over the shaft before the deck reaches the feet', () => {
    // A hero at the very edge of a ledge, a quarter of a tile over a shaft, as a deck rises
    // up it and comes back: no step-up from the side, so never pulled up ahead of the deck.
    const s = sim(
      room(16, [['S', 2, 3], ...fill(' ', 6, 7, 1, 2)], {
        lifts: [{ x: 6, y: 1, top: 6, w: 2, period: 2 }],
      }),
    );
    const lift = s.things.find((t) => t.kind === 'lift');
    if (!lift) throw new Error('no lift');
    Object.assign(s.hero, { x: 6 - HERO.w + 0.25, y: 3, vx: 0, vy: 0, state: 'ground' });
    let catches = 0;
    for (let i = 0; i < 240; i++) {
      // Where the deck stood, against the feet, the step before it picked the hero up (a deck
      // that rose past the feet in its last move counts as having reached them).
      const gap = lift.y - Math.max(0, lift.dy ?? 0) - s.hero.y;
      const riding = Boolean(s.onLift);
      run(s, STILL, 1);
      if (riding || !s.onLift) continue;
      catches++;
      expect(gap).toBeLessThanOrEqual(0.02);
    }
    expect(catches).toBeGreaterThan(0);
  });
});
