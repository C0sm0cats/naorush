import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CAMPAIGN, LEVELS, ROOM_W } from '../src/data/levels/index.js';
import { createSim, step } from '../src/game/sim.js';
import { solve } from '../src/game/solver.js';
import { bot, playSlices, slicePlan, stageDeaths } from './kit/bot.js';
import { CLUMSY, curveFaults, loadStage, placeAt, stageOf } from './kit/index.js';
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

  it('sees a fall into the void from the rim left behind or the red cross, not the foot of the map', () => {
    /**
     * An open stage 26 tiles high (the void under it, as on the roof): a pillar on the
     * left, its top at y 21 (`slab` unset), or a floor at y `slab` with three loose slabs
     * (x 5–7) over the void.
     * @param {number} [slab]
     */
    const openPit = (slab) => {
      const w = 30;
      const h = 26;
      const map = Array.from({ length: h }, (_, row) => {
        const y = h - 1 - row;
        return Array.from({ length: w }, (_, c) => {
          if (y === h - 1 || c === 0 || c === w - 1) return '#';
          if (slab === undefined) return c <= 10 && y <= 20 ? '#' : c === 3 && y === 21 ? 'S' : ' ';
          if (y > slab) return c === 2 && y === slab + 1 ? 'S' : ' ';
          if (c >= 5 && c <= 7) return y === slab ? '-' : ' ';
          return c <= 10 ? '#' : ' ';
        }).join('');
      });
      return { map, open: true };
    };
    /** @param {{map: string[], open: boolean}} def @param {number} stop Walks right until x ≥ stop. */
    const fallInto = (def, stop) => {
      const s = sim(def);
      const w = witness({ ...levelOf(def), theme: 'rooftop' }, { stage: 4 });
      for (let i = 0; i < 1200 && s.hero.state !== 'dead'; i++) {
        step(s, input({ right: s.hero.x < stop }));
        w.onStep(s);
      }
      expect(w.deaths).toHaveLength(1);
      return w.deaths[0];
    };

    // Walking off the pillar's top (y 21) into 23 tiles of void: the rim is on both
    // screens when left, and the red cross has said « lethal » since before the step off.
    // The foot of the map, the old spot, is far under the bottom of the frame.
    const rim = fallInto(openPit(), 99);
    expect(rim).toMatchObject({
      cause: 'void',
      at: { y: 21 },
      rim: { pc: true, portrait: true },
      seen: { pc: true, portrait: true },
      warned: null,
      ok: true,
    });
    expect(/** @type {number} */ (rim.mark)).toBeGreaterThanOrEqual(LEAD);

    // Standing on loose slabs at y 0 until they give way: no rim left (the slab is gone)
    // and a fall of three tiles, its red cross less than LEAD before the death. A fall
    // nobody could see coming stays unseen on both screens.
    const slab = fallInto(openPit(0), 5.4);
    expect(slab).toMatchObject({
      cause: 'void',
      rim: { pc: false, portrait: false },
      seen: { pc: false, portrait: false },
      ok: false,
    });
    expect(/** @type {number} */ (slab.mark)).toBeLessThan(LEAD);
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

describe('no death unseen on an upright phone (GP-5 4)', () => {
  // The death map in a blocking test, kept fast: the bot plays every stage room by room
  // (tests/kit/bot.js playSlices, the duels left out as in stageDeaths) along the routes
  // kept for the camera (tests/camera-routes.json: never the solver, which takes minutes
  // and half a gigabyte on the roof), both heroes, with fixed seeds, the witness riding
  // along. Every death must have been seen on an upright phone (the cause in frame 0.4 s
  // before, the void by its rim or the red cross). About three minutes a seed.
  const SEEDS = [1, 2];
  const KEYS = /** @type {const} */ (['left', 'right', 'up', 'down', 'jump', 'fire']);
  const ROUTES = /** @type {Record<string, string>} */ (
    JSON.parse(readFileSync(new URL('./camera-routes.json', import.meta.url), 'utf8'))
  );
  /** @param {string} route */
  const inputsOf = (route) =>
    route.split(' ').flatMap((r) => {
      const [bits, n] = r.split('*').map(Number);
      const keys = input(Object.fromEntries(KEYS.map((k, i) => [k, Boolean(bits & (1 << i))])));
      return Array.from({ length: n }, () => keys);
    });
  let total = 0;
  let stages = 0;

  LEVELS.forEach((level, index) => {
    it(`${level.id}: every death of the bot seen on an upright phone`, () => {
      const arena = level.boss ? Math.floor(level.boss.arena[0] / ROOM_W) : Infinity;
      /** @type {string[]} */
      const unseen = [];
      for (const hero of /** @type {const} */ (['kevin', 'charline'])) {
        const route = ROUTES[`${level.id} ${hero}`];
        expect(route, `${level.id} ${hero}: a kept route`).toBeTruthy();
        const slices = slicePlan(createSim(level, hero), inputsOf(route)).filter(
          (sl) => sl.room < arena,
        );
        for (const seed of SEEDS) {
          const { seen } = playSlices(slices, {
            reaction: 0.12,
            jitter: 2,
            maxNodes: 60000,
            searchBudget: 150000,
            maxRetries: 8,
            seed: seed * 1000,
            watch: () => witness(level, { stage: index }),
          });
          total += seen.length;
          for (const d of seen)
            if (!d.seen.portrait) unseen.push(`${hero} seed ${seed}: ${d.cause} ${d.link}`);
        }
      }
      stages++;
      expect(unseen).toEqual([]);
    }, 1_800_000);
  });

  it('measures something: deaths over the stages', () => {
    // Fewer stages when filtered: only a full pass counts the deaths.
    if (stages === LEVELS.length) expect(total).toBeGreaterThanOrEqual(10);
  });
});

describe('the story’s curve (DF-16)', () => {
  it('judges the curve without a floor: no easier stage on the way, no wall', () => {
    // The 15th round's measure (20 runs a stage, the roof 6): flat, then a wall. Every
    // drop and the roof's cliff are named; the old test's floor (any value under 1 counted
    // as 1) passed it as 1 · 1 · 1.3 · 1 · 6.2.
    const names = ['parking', 'lcp7', 'ts', 'copil', 'rooftop'];
    const faults = curveFaults([0.8, 0.05, 1.3, 0.65, 6.17], names);
    expect(faults).toEqual([
      'parking 0.8 → lcp7 0.05: easier (under 0.9 ×)',
      'lcp7 0.05 → ts 1.3: a wall (over 2.5 ×)',
      'ts 1.3 → copil 0.65: easier (under 0.9 ×)',
      'copil 0.65 → rooftop 6.17: a wall (over 2.5 ×)',
    ]);
    expect(curveFaults([1, 1, 1.3, 1, 6.2])).not.toEqual([]);
    // A rise, a small dip within noise, and a last step under 2.5 ×: progressive.
    expect(curveFaults([0.8, 1, 1.3, 1.2, 2.9])).toEqual([]);
    // A stage nobody dies on, after one that kills: easier, not noise.
    expect(curveFaults([0.8, 0])).toHaveLength(1);
  });

  // DF-16, slow (hours: ten runs a hero with the clumsy bot, the roof included):
  //   NAO_CURVE=1 npx vitest run tests/deathmap.test.js -t curve
  // The same measure stage by stage, in parallel: node scripts/kit.js curve --stage=N, then
  // node scripts/kit.js curve --values=a,b,c,d,e.
  // Fails on the maps of 511a2da (LCP7 far easier than the parking, the roof a wall: DF-14,
  // DF-16); the levels' agent is reworking them: once the curve holds, `it.fails` becomes `it`.
  (process.env.NAO_CURVE ? it.fails : it.skip)(
    'keeps the story’s curve progressive for a clumsy player: each stage ≥ 0.9 × the one before, ≤ 2.5 ×',
    () => {
      const story = LEVELS.slice(0, CAMPAIGN);
      const curve = story.map((level) => {
        let deaths = 0;
        let runs = 0;
        for (const hero of /** @type {const} */ (['kevin', 'charline'])) {
          const start = createSim(level, hero);
          const plan = solve(start, { maxNodes: level.boss ? 500000 : 200000 });
          expect(plan.won, `${level.id}, ${hero}`).toBe(true);
          const r = stageDeaths(level, start, plan.inputs, { runs: 10, ...CLUMSY });
          deaths += r.deaths;
          runs += r.runs;
        }
        return deaths / runs;
      });
      const faults = curveFaults(
        curve,
        story.map((l) => l.id),
      );
      expect(faults, curve.map((v) => v.toFixed(2)).join(' · ')).toEqual([]);
    },
    12 * 3600_000,
  );
});
