import { describe, expect, it } from 'vitest';
import { ROOM_W } from '../src/data/levels/index.js';
import { step } from '../src/game/sim.js';
import { bot } from './kit/bot.js';
import { loadStage, placeAt, stageOf } from './kit/index.js';
import { LEAD, witness } from './kit/witness.js';
import { fill, input, room, sim } from './mechanics-kit.js';

/** A level made of a map only, for the witness (`theme` decides the open sky). */
const levelOf = (/** @type {{map: string[]}} */ def) =>
  /** @type {import('../src/data/levels/index.js').Level} */ (
    /** @type {unknown} */ ({ ...def, id: 'test', rooms: ['test'], theme: 'office' })
  );

/**
 * A ledge 20 tiles above a floor of live cables: walking off it is a long fall into
 * cables the camera cannot show from the top.
 */
function deepPit() {
  const w = 30;
  const h = 26;
  const rows = Array.from({ length: h }, (_, row) => {
    const y = h - 1 - row;
    return Array.from({ length: w }, (_, c) => {
      if (y === 0 || y === h - 1 || c === 0 || c === w - 1) return '#';
      if (c <= 10 && y <= 20) return '#';
      if (c > 10 && y === 1) return '^';
      if (c === 3 && y === 21) return 'S';
      return ' ';
    }).join('');
  });
  return { map: rows };
}

/** Steps `s` with `inp` until the hero dies (or `max` frames), the witness following. */
function walkToDeath(
  /** @type {import('../src/game/sim.js').Sim} */ s,
  /** @type {ReturnType<typeof witness>} */ w,
  max = 600,
) {
  for (let i = 0; i < max && s.hero.state !== 'dead'; i++) {
    step(s, input({ right: true }));
    w.onStep(s);
  }
}

describe('death witness (ST-4, IN-16)', () => {
  it('flags a death whose cause was off screen 0.4 s before', () => {
    const def = deepPit();
    const s = sim(def);
    const w = witness(levelOf(def), { stage: 0 });
    walkToDeath(s, w);
    expect(w.deaths).toHaveLength(1);
    const d = w.deaths[0];
    expect(d.cause).toBe('cables');
    expect(d.at.y).toBeLessThan(3);
    // Twenty tiles under the ledge: under the bottom edge of both screens.
    expect(d.seen).toEqual({ pc: false, portrait: false });
    expect(d.ndc.pc[1]).toBeLessThan(-1);
    expect(d.warned).toBeNull();
    expect(d.ok).toBe(false);
    expect(d.link).toBe('?stage=0&room=0&hero=k&freeze=1');
  });

  it('witnesses cables in plain view, and a trap only once warned 0.4 s before', () => {
    // Walking into live cables on the floor ahead: seen on both screens, no tell needed.
    const def = room(16, fill('^', 6, 9, 2, 2));
    const s = sim(def);
    const w = witness(levelOf(def), { stage: 0 });
    walkToDeath(s, w);
    expect(w.deaths).toHaveLength(1);
    expect(w.deaths[0]).toMatchObject({
      cause: 'cables',
      seen: { pc: true, portrait: true },
      warned: null,
      ok: true,
    });

    // A drawer slamming out: a death by a thing, judged on its rattle.
    const drawer = room(16, [
      ['#', 9, 3],
      ['#', 9, 4],
      ['#', 9, 5],
      ['d', 8, 3],
    ]);
    const t = sim(drawer);
    t.hero.hearts = 1;
    const v = witness(levelOf(drawer), { stage: 0 });
    for (let i = 0; i < 900 && t.hero.state !== 'dead'; i++) {
      step(t, input({ right: t.hero.x < 7.2 }));
      v.onStep(t);
    }
    expect(v.deaths).toHaveLength(1);
    const d = v.deaths[0];
    expect(d.cause).toBe('drawer');
    expect(d.seen).toEqual({ pc: true, portrait: true });
    expect(d.lead).not.toBeNull();
    expect(d.warned).toBe(/** @type {number} */ (d.lead) >= LEAD - 1e-6);
  });

  it('counts a walking intern in frame as seen and warned, finds a KPI slide gone on impact', () => {
    /** @param {import('../src/game/world.js').LevelDef} def @param {(s: import('../src/game/sim.js').Sim) => import('../src/game/sim.js').Input} drive */
    const deathIn = (def, drive) => {
      const s = sim(def);
      s.hero.hearts = 1;
      const w = witness(levelOf(def), { stage: 0 });
      for (let i = 0; i < 900 && s.hero.state !== 'dead'; i++) {
        step(s, drive(s));
        w.onStep(s);
      }
      expect(w.deaths).toHaveLength(1);
      return { s, d: w.deaths[0] };
    };
    // Walking into the back of an intern who walks the same way: never a rush, never a
    // tell; their body in plain view is the warning (COPIL Salle de crise, Loges ×4 each).
    const walker = deathIn(room(24, [['i', 6, 3]]), () => input({ right: true }));
    expect(walker.s.things.find((t) => t.kind === 'intern')?.state).toBe('walk');
    expect(walker.d).toMatchObject({
      cause: 'intern',
      seen: { pc: true, portrait: true },
      warned: null,
      ok: true,
    });
    // Standing against a projector: its slide is thrown and hits within one step, never
    // listed between two (COPIL Amphi des KPI). Found by its throw, on screen, warned by
    // the projector's flicker.
    const slide = deathIn(room(16, [['J', 9, 3]]), (s) => input({ right: s.hero.x < 8 }));
    expect(slide.d.cause).toBe('kpi');
    expect(Number.isFinite(slide.d.ndc.pc[0])).toBe(true);
    expect(slide.d.at.x).toBeGreaterThan(9);
    expect(slide.d).toMatchObject({ seen: { pc: true, portrait: true }, warned: true, ok: true });
    expect(/** @type {number} */ (slide.d.lead)).toBeGreaterThanOrEqual(LEAD);
  });

  it('follows a bot run on the parking: one row per death, both screens, a link', () => {
    // A stretch of the parking (rooms 4 to 6, cable pits included), a few seconds.
    const { index, level } = stageOf('parking');
    const s = loadStage(index, 'kevin');
    placeAt(s, 4);
    const gx = 6 * ROOM_W;
    const goal = {
      x: gx,
      y: 3,
      done: (/** @type {import('../src/game/sim.js').Sim} */ t) =>
        t.hero.x >= gx && t.hero.state === 'ground',
    };
    const w = witness(level, { stage: index });
    const run = bot(s, {
      seed: 2,
      goal,
      maxTime: 90,
      maxNodes: 20000,
      searchBudget: 40000,
      maxRetries: 4,
      onStep: w.onStep,
    });
    expect(w.deaths).toHaveLength(run.deaths);
    for (const d of w.deaths) {
      expect(d.room).toBeGreaterThanOrEqual(4);
      expect(Object.keys(d.seen).sort()).toEqual(['pc', 'portrait']);
      expect(d.ok).toBe(d.seen.pc && d.seen.portrait && d.warned !== false);
      expect(d.link).toBe(`?stage=${index}&room=${d.room}&hero=k&freeze=1`);
    }
  });
});
