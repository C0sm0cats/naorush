import { describe, expect, it } from 'vitest';
import {
  LANDING_MARK,
  TRAIL,
  camView,
  drawLanding,
  drawPrefs,
  drawTrail,
  landingShown,
  screenBands,
  trackTrail,
  trail,
} from '../src/app/draw-things.js';
import { FLIGHT, LANDED, LANDING, landingProbe, markShown } from '../src/game/landing.js';
import { LEVELS } from '../src/data/levels/index.js';
import { HERO, TILE, createSim, step, tileAt } from '../src/game/sim.js';
import { hurt } from '../src/game/world.js';
import { IDLE, fill, input, room, run, runUntil, sim } from './mechanics-kit.js';

/**
 * IN-28 « Point de chute » (the probe and its mark) and IN-29 « Empreintes du dernier
 * essai » (the trail of the failed try). The probe's accuracy over the solver's moves on
 * every stage is measured by tests/feel.test.js (GP-10).
 *
 * @typedef {import('./mechanics-kit.js').Sim} Sim
 */

/** A shaft 30 tiles tall: floor rows y = 0..2, open above (as feel.test.js). */
const SHAFT = {
  map: Array.from({ length: 30 }, (_, row) => (29 - row <= 2 ? '#'.repeat(5) : '#   #')),
};

/** @param {Sim} s @param {number} h */
function dropFrom(s, h) {
  s.hero.x = 1.5;
  Object.assign(s.hero, { y: 3 + h, state: 'air', fallFrom: 3 + h, vx: 0, vy: 0 });
}

describe('landing probe (IN-28)', () => {
  it('agrees with the simulation on every drop height: safe up to the hurt height, a heart past it', () => {
    for (const hero of /** @type {const} */ (['kevin', 'charline']))
      for (let h = 1; h <= 20; h += 0.25) {
        const s = sim(SHAFT, hero);
        dropFrom(s, h);
        const p = landingProbe(s, 0, false);
        const told = p.cost;
        expect(p.kind).toBe('floor');
        expect(p.y).toBe(3);
        const hearts = s.hero.hearts;
        runUntil(s, IDLE, (x) => x.hero.state !== 'air', 240);
        expect(told, `${hero} ${h}`).toBe(s.hero.hearts < hearts ? 'heart' : 'safe');
      }
    expect(FLIGHT.hurt).toBeGreaterThan(6);
  });

  it('tells the void and live cables apart from a floor, where they are', () => {
    // The void: an open stage with a gap in the floor.
    const open = sim(room(20, [...fill(' ', 8, 10, 0, 2)], { open: true }));
    Object.assign(open.hero, { x: 8.7, y: 3, state: 'air', fallFrom: 3, vx: 0, vy: 0 });
    let p = landingProbe(open, 0, false);
    expect([p.cost, p.kind]).toEqual(['lethal', 'void']);
    // Live cables at the bottom of a pit.
    const pit = sim(room(20, [...fill(' ', 8, 10, 1, 2), ...fill('^', 8, 10, 1, 1)]));
    Object.assign(pit.hero, { x: 8.7, y: 5, state: 'air', fallFrom: 5, vx: 0, vy: 0 });
    p = landingProbe(pit, 0, false);
    expect([p.cost, p.kind, p.y]).toEqual(['lethal', 'cables', 2]);
    expect(p.x).toBeCloseTo(8.7 + HERO.w / 2, 1);
    // And it is right: the simulation sends the hero back to the badge there.
    const events = run(pit, IDLE, 60);
    expect(events.some((e) => e.type === 'death' && e.cause === 'cables')).toBe(true);
  });

  it('reads a walk off a rim before the feet leave the floor, and nothing standing still', () => {
    const def = room(24, [...fill(' ', 10, 22, 1, 2), ...fill('^', 10, 22, 1, 1)]);
    const s = sim(def);
    Object.assign(s.hero, { x: 7.5, y: 3, state: 'ground', facing: 1 });
    expect(landingProbe(s).cost).toBe('none');
    // Walking towards the rim: the reading comes before the drop.
    /** @type {string[]} */
    const told = [];
    for (let i = 0; i < 60 && s.hero.state === 'ground'; i++) {
      told.push(landingProbe(s, 1, false).cost);
      step(s, input({ right: true }));
    }
    expect(s.hero.state).toBe('air');
    expect(told.at(-1)).toBe('lethal');
    // Far from the rim, nothing yet.
    expect(told[0]).toBe('none');
  });

  it('counts a ledge caught on the way down as safe, unless the feet hang in cables', () => {
    // A wall of 3 to the right of a drop: falling against it, the hands catch its top.
    const s = sim(room(20, [...fill(' ', 6, 9, 1, 2), ...fill('#', 10, 10, 3, 5)]));
    Object.assign(s.hero, { x: 9.3, y: 6.4, state: 'air', fallFrom: 6.4, vx: 0, vy: 0, facing: 1 });
    const p = landingProbe(s, 1, false);
    const caught = runUntil(s, input({ right: true }), (x) => x.hero.state !== 'air', 120);
    expect(caught.ok).toBe(true);
    expect(p.kind === 'ledge' ? 'hang' : 'ground').toBe(s.hero.state);
    expect(p.cost).toBe('safe');
  });

  it('lands on a lift where the lift will be, not where it is', () => {
    const def = room(20, [...fill(' ', 6, 13, 1, 2)], {
      lifts: [{ x: 8, y: 1, top: 6, w: 2, period: 4 }],
    });
    const s = sim(def);
    let agree = 0,
      n = 0;
    for (let t = 0; t < 4; t += 0.25) {
      const a = sim(def);
      run(a, IDLE, Math.round(t * 60));
      Object.assign(a.hero, { x: 8.7, y: 9, state: 'air', fallFrom: 9, vx: 0, vy: 0 });
      const p = landingProbe(a, 0, false);
      runUntil(a, IDLE, (x) => x.hero.state !== 'air', 240);
      n++;
      if (p.kind === 'lift' && Math.abs(p.y - a.hero.y) < 0.05) agree++;
    }
    expect(s.things.some((t) => t.kind === 'lift')).toBe(true);
    expect(agree / n).toBeGreaterThanOrEqual(0.9);
  });

  /** Floor at y = 5 on both sides of a pit of live cables (columns 12 to 15). */
  const E2 = room(30, [
    ...fill('#', 1, 28, 3, 4),
    ...fill(' ', 12, 15, 1, 4),
    ...fill('^', 12, 15, 1, 1),
  ]);

  it('reads the keys as the game holds them: a jump let go too short shows the cross (RV-19)', () => {
    // Running to the rim and jumping, « droite » let go 4 to 24 steps into the jump: the
    // simulation brakes in the air and drops into the cables. The probe, as drawLanding
    // calls it (no argument), says so; still holding « droite », the far side is reached.
    for (const hero of /** @type {const} */ (['kevin', 'charline']))
      for (const release of [4, 8, 12, 16, 20, 24, Infinity]) {
        const s = sim(E2, hero);
        Object.assign(s.hero, { x: 3, y: 5 });
        for (let i = 0; i < 600 && s.hero.x + HERO.w < 11.9; i++) step(s, input({ right: true }));
        /** @type {string} */
        let told = '';
        let shown = false;
        for (let f = 0; f < 200; f++) {
          step(s, input({ right: f < release, jump: true }));
          if (f + 1 === (release === Infinity ? 6 : release + 6)) {
            const p = landingProbe(s);
            told = `${p.cost} ${p.kind}`;
            shown = markShown(p);
          }
          if (s.hero.state === 'dead' || s.hero.state === 'hang') break;
          if (f > 2 && s.hero.state === 'ground') break;
        }
        const tag = `${hero} release ${release}`;
        if (release === Infinity) {
          expect(s.hero.state, tag).not.toBe('dead');
          expect(told.startsWith('safe'), `${tag}: ${told}`).toBe(true);
        } else {
          expect(s.hero.state, tag).toBe('dead');
          expect(told, tag).toBe('lethal cables');
          expect(shown, tag).toBe(true);
        }
      }
  });

  it('lets « bas » held drop past a ledge, as the simulation does (RV-21)', () => {
    // A wall of 3 to the right of a pit of live cables: falling against it, the hands
    // catch its top, unless « bas » is held.
    const def = room(20, [
      ...fill(' ', 6, 9, 1, 2),
      ...fill('^', 6, 9, 1, 1),
      ...fill('#', 10, 10, 3, 5),
    ]);
    for (const down of [false, true]) {
      const s = sim(def);
      Object.assign(s.hero, { x: 9.3, y: 5.2, state: 'air', fallFrom: 5.2, vx: 0, vy: 0 });
      const keys = input({ right: true, down });
      step(s, keys);
      const p = landingProbe(s);
      const told = [p.cost, p.kind, markShown(p)];
      runUntil(s, keys, (x) => x.hero.state !== 'air', 120);
      if (down) {
        expect(told).toEqual(['lethal', 'cables', true]);
        expect(s.hero.state).toBe('dead');
      } else {
        expect(told).toEqual(['safe', 'ledge', false]);
        expect(s.hero.state).toBe('hang');
      }
    }
  });

  it('follows a blow with no key held, and a turn in the air, as the simulation does (QA-12)', () => {
    // Knocked back towards a pit of live cables with no key held: the hero brakes in the
    // air; the probe never shows the cross where the simulation lands safe.
    const pit = room(24, [...fill(' ', 10, 15, 1, 2), ...fill('^', 10, 15, 1, 1)]);
    let lies = 0,
      n = 0;
    for (let x = 6; x <= 9.41; x += 0.2) {
      const s = sim(pit);
      Object.assign(s.hero, { x, y: 3, state: 'ground', facing: -1 });
      step(s, IDLE);
      hurt(s, s.hero, 'hurt', x - 1);
      const p = landingProbe(s);
      runUntil(s, IDLE, (k) => k.hero.state === 'ground' || k.hero.state === 'dead', 200);
      n++;
      if ((p.cost === 'lethal') !== (s.hero.state === 'dead')) lies++;
    }
    expect(n).toBe(18);
    expect(lies).toBe(0);
    // A jump towards the pit, turned round in the air: back on the near floor, no cross.
    const s = sim(pit);
    Object.assign(s.hero, { x: 7.5, y: 3, state: 'ground', facing: 1 });
    run(s, input({ right: true }), 10);
    run(s, input({ right: true, jump: true }), 4);
    /** @type {string[]} */
    const told = [];
    for (let i = 0; i < 120 && s.hero.state === 'air'; i++) {
      step(s, input({ left: true, jump: true }));
      if (i >= 1 && s.hero.state === 'air') told.push(landingProbe(s).cost);
    }
    expect(s.hero.state).toBe('ground');
    expect(s.hero.x).toBeLessThan(10);
    expect(told.length).toBeGreaterThan(5);
    expect(told.filter((c) => c === 'lethal')).toEqual([]);
  });

  it('colours a hard landing by what it costs: the last heart, « Détendu », a blink, a lift (QA-11)', () => {
    /**
     * Probe then simulation, a 10-tile drop.
     * @param {Partial<{hearts: number, assist: boolean, invuln: number}>} o
     */
    const fall = (o) => {
      const s = sim(SHAFT);
      s.assist = Boolean(o.assist);
      dropFrom(s, 10);
      Object.assign(s.hero, { hearts: o.hearts ?? 3, invuln: o.invuln ?? 0 });
      const told = landingProbe(s).cost;
      const hearts = s.hero.hearts;
      runUntil(s, IDLE, (x) => x.hero.state !== 'air', 240);
      const real = s.hero.state === 'dead' ? 'lethal' : s.hero.hearts < hearts ? 'heart' : 'safe';
      return [told, real];
    };
    expect(fall({})).toEqual(['heart', 'heart']);
    expect(fall({ hearts: 1 })).toEqual(['lethal', 'lethal']);
    expect(fall({ hearts: 1, assist: true })).toEqual(['safe', 'safe']);
    expect(fall({ assist: true })).toEqual(['safe', 'safe']);
    expect(fall({ invuln: 1.4 })).toEqual(['safe', 'safe']);
    // A blink that ends before the landing (44 steps down) still costs the heart.
    expect(fall({ invuln: 0.3 })).toEqual(['heart', 'heart']);
    // A lift deck, however far below: no heart (step() lands on it without a check).
    const s = sim(room(20, [...fill(' ', 6, 13, 1, 2)], { lifts: [{ x: 8, y: 1, top: 1, w: 2 }] }));
    step(s, IDLE);
    Object.assign(s.hero, { x: 8.5, y: 9.3, state: 'air', fallFrom: 9.3, vx: 0, vy: 0 });
    const p = landingProbe(s);
    expect([p.kind, p.cost]).toEqual(['lift', 'safe']);
    expect(p.fall).toBeGreaterThan(FLIGHT.hurt);
    const hearts = s.hero.hearts;
    runUntil(s, IDLE, (x) => x.hero.state !== 'air', 240);
    expect(s.onLift).not.toBeNull();
    expect(s.hero.hearts).toBe(hearts);
    // The mark: red cross on the last heart, white chevron in « Détendu ».
    camView.on = false;
    const last = sim(SHAFT);
    dropFrom(last, 10);
    last.hero.hearts = 1;
    drawLanding(fakeView(), [], last, 0);
    expect(landingShown.cost).toBe('lethal');
    last.assist = true;
    drawLanding(fakeView(), [], last, 0);
    expect(landingShown.cost).toBe('safe');
  });

  it('says nothing hanging, climbing or dead, and always answers in the same object', () => {
    const s = sim(SHAFT);
    for (const state of /** @type {const} */ (['hang', 'climb', 'dead'])) {
      s.hero.state = state;
      expect(landingProbe(s).cost).toBe('none');
    }
    dropFrom(s, 3);
    expect(landingProbe(s)).toBe(LANDED);
    // A short hop shows no mark; a drop deeper than LANDING.show does.
    expect(markShown(landingProbe(s))).toBe(true);
    dropFrom(s, LANDING.show - 0.5);
    expect(markShown(landingProbe(s))).toBe(false);
  });
});

describe('what changes under the flight (GP-5)', () => {
  /**
   * What the simulation does from here with the keys held: 'safe', 'heart', 'lethal', or
   * 'blow' (hit or pushed on the way: not a landing).
   * @param {Sim} s @param {import('./mechanics-kit.js').Input} keys
   */
  function outcome(s, keys) {
    for (let i = 0; i < 300; i++) {
      step(s, keys);
      if (s.events.some((e) => e.type === 'death')) return 'lethal';
      if (s.events.some((e) => e.type === 'hardland')) return 'heart';
      if (s.events.some((e) => e.type === 'hurt' || e.type === 'bump')) return 'blow';
      if (s.hero.state !== 'air') return 'safe';
    }
    return 'none';
  }

  it('lets a slab the hero jumped off give way before the landing, as the simulation does', () => {
    // Three loose slabs over live cables; the hero stands on the middle one, then jumps.
    const def = room(20, [...fill('-', 8, 10, 2, 2), ...fill('^', 8, 10, 1, 1)]);
    for (const hero of /** @type {const} */ (['kevin', 'charline']))
      for (const dir of [0, 1]) {
        const s = sim(def, hero);
        Object.assign(s.hero, { x: 9.5 - HERO.w / 2, y: 3, state: 'ground', facing: 1 });
        step(s, IDLE);
        expect(s.things.find((t) => t.kind === 'loose' && t.x === 9)?.state).toBe('shaking');
        const keys = input({ jump: true, right: dir > 0 });
        step(s, keys);
        expect(s.hero.state).toBe('air');
        const told = landingProbe(s).cost;
        expect(told, `${hero} ${dir}`).toBe(outcome(s, keys));
        // A straight jump comes down where the slab was: the cables.
        if (dir === 0) expect(told).toBe('lethal');
      }
  });

  it('leaves the tiles as it found them', () => {
    const s = sim(room(20, [...fill('-', 8, 10, 2, 2), ...fill('^', 8, 10, 1, 1)]));
    Object.assign(s.hero, { x: 9.5 - HERO.w / 2, y: 3, state: 'ground', facing: 1 });
    step(s, IDLE);
    step(s, input({ jump: true }));
    const before = s.tiles.slice();
    landingProbe(s);
    expect(s.tiles).toEqual(before);
    expect(tileAt(s, 9, 2)).toBe(TILE.LOOSE);
  });

  it('reads live cables flush with a rim the hero lands on (the body over them)', () => {
    // Cables flush with the floor at x 10: a landing with the middle of the hero over them,
    // a foot on the floor beside, sends the hero back to the badge.
    const def = room(20, [['^', 10, 2]]);
    for (const hero of /** @type {const} */ (['kevin', 'charline'])) {
      const s = sim(def, hero);
      Object.assign(s.hero, {
        x: 10.2 - HERO.w / 2,
        y: 7,
        state: 'air',
        fallFrom: 7,
        vx: 0,
        vy: 0,
      });
      const p = landingProbe(s, 0, false);
      expect([p.cost, p.kind], hero).toEqual(['lethal', 'cables']);
      expect(outcome(s, IDLE), hero).toBe('lethal');
    }
  });

  it('foresees the slabs a rolling chair cracks on its way, as the simulation does', () => {
    // A chair rolling right over three loose slabs above live cables; the hero comes down
    // onto them from above, sooner or later.
    const def = room(24, [['c', 9, 3], ...fill('-', 10, 15, 2, 2), ...fill('^', 10, 15, 1, 1)]);
    const seen = new Set();
    let n = 0;
    for (const hero of /** @type {const} */ (['kevin', 'charline']))
      for (let vy = -2; vy <= 8; vy += 1)
        for (let col = 10; col <= 15; col++) {
          const s = sim(def, hero);
          const chair = /** @type {import('../src/game/world.js').Thing} */ (
            s.things.find((t) => t.kind === 'chair')
          );
          Object.assign(chair, { state: 'rolling', vx: 6.5, t: 0 });
          Object.assign(s.hero, {
            x: col + 0.5 - HERO.w / 2,
            y: 9,
            state: 'air',
            fallFrom: 9,
            vx: 0,
            vy,
          });
          const told = landingProbe(s, 0, false).cost;
          const real = outcome(s, IDLE);
          if (real === 'blow') continue;
          n++;
          seen.add(real);
          expect(told, `${hero} vy ${vy} over ${col}`).toBe(real);
        }
    expect(n).toBeGreaterThan(80);
    // Both: a landing before the chair cracks the slab, and one after it gave way.
    expect([...seen].sort()).toEqual(['lethal', 'safe']);
  });
});

/** A LevelView stand-in recording the items drawn. */
function fakeView() {
  const cube = /** @type {any} */ ({ name: 'cube' });
  return /** @type {any} */ ({
    cube,
    things: {},
    glow: () => ({ mesh: cube, model: new Float32Array(16) }),
    lights: [],
  });
}

describe('landing mark (IN-28)', () => {
  it('shows the cost in colour and shape: white chevron, double amber chevron, red cross', () => {
    camView.on = false;
    const view = fakeView();
    /** @type {Record<string, {n: number, tint: number[]}>} */
    const seen = {};
    for (const [h, cost] of /** @type {const} */ ([
      [3, 'safe'],
      [9, 'heart'],
    ])) {
      const s = sim(SHAFT);
      dropFrom(s, h);
      /** @type {any[]} */
      const items = [];
      drawLanding(view, items, s, 1);
      expect(landingShown.on).toBe(true);
      expect(landingShown.cost).toBe(cost);
      expect(landingShown.y).toBe(3);
      seen[cost] = { n: items.length, tint: items.at(-1).tint };
    }
    const pit = sim(room(20, [...fill(' ', 8, 10, 1, 2), ...fill('^', 8, 10, 1, 1)]));
    Object.assign(pit.hero, { x: 8.7, y: 6, state: 'air', fallFrom: 6, vx: 0, vy: 0 });
    /** @type {any[]} */
    const items = [];
    drawLanding(view, items, pit, 1);
    expect(landingShown.cost).toBe('lethal');
    seen.lethal = { n: items.length, tint: items.at(-1).tint };
    // White, amber, red: the warning language of the traps.
    expect(seen.safe.tint[2]).toBeGreaterThan(1);
    expect(seen.heart.tint[0]).toBeGreaterThan(2 * seen.heart.tint[1]);
    expect(seen.lethal.tint[0]).toBeGreaterThan(10 * seen.lethal.tint[1]);
    // Shapes apart too: the heart's double chevron has two more bars than the safe one.
    expect(seen.heart.n).toBe(seen.safe.n + 2);
    expect(seen.lethal.n).toBe(seen.safe.n);
    // Never more than a handful of items.
    expect(Math.max(seen.safe.n, seen.heart.n, seen.lethal.n)).toBeLessThanOrEqual(5);
  });

  it('stands a chevron up facing the screen, over the floor patch', () => {
    camView.on = false;
    const s = sim(SHAFT);
    dropFrom(s, 4);
    /** @type {any[]} */
    const items = [];
    drawLanding(fakeView(), items, s, 0);
    // The patch lies flat (thin in y); the chevron's bars stand in the screen plane (thin in z).
    const flat = items.filter((it) => Math.abs(it.model[5]) < 0.03);
    const upright = items.filter((it) => Math.abs(it.model[10]) < 0.2);
    expect(flat.length).toBe(1);
    expect(upright.length).toBe(2);
    for (const it of upright) {
      expect(it.model[13]).toBeGreaterThan(3);
      expect(it.model[14]).toBeCloseTo(LANDING_MARK.z);
    }
  });

  it('waits on the bottom edge of the view when the landing is out of frame (void, upright phone)', () => {
    const open = sim(room(20, [...fill(' ', 8, 10, 0, 2)], { open: true }));
    Object.assign(open.hero, { x: 8.7, y: 3, state: 'air', fallFrom: 3, vx: 0, vy: 0 });
    Object.assign(camView, { on: true, x: 9, y: 5, hw: 3, hh: 4 });
    drawLanding(fakeView(), [], open, 0);
    expect(landingShown.cost).toBe('lethal');
    expect(landingShown.edge).toBe(true);
    // An upright view (narrower than tall): above the touch buttons.
    expect(landingShown.y).toBeCloseTo(
      5 - 4 + Math.max(LANDING_MARK.edge, 4 * LANDING_MARK.upright),
    );
    // A wide one: LANDING_MARK.edge from the bottom.
    Object.assign(camView, { hw: 8, hh: 4 });
    drawLanding(fakeView(), [], open, 0);
    expect(landingShown.y).toBeCloseTo(5 - 4 + LANDING_MARK.edge);
    camView.on = false;
  });

  it('keeps still without « Flashs », bobs gently with it; bigger in « Contraste élevé »', () => {
    camView.on = false;
    const s = sim(SHAFT);
    dropFrom(s, 4);
    const view = fakeView();
    const tipAt = (/** @type {number} */ t) => {
      /** @type {any[]} */
      const items = [];
      drawLanding(view, items, s, t);
      return items.at(-1).model[13];
    };
    view.flash = false;
    expect(tipAt(0)).toBe(tipAt(0.26));
    view.flash = true;
    expect(Math.abs(tipAt(0) - tipAt(0.26))).toBeGreaterThan(0.03);
    expect(Math.abs(tipAt(0) - tipAt(0.26))).toBeLessThanOrEqual(2 * LANDING_MARK.bob);
    view.flash = false;
    /** @param {boolean} contrast */
    const size = (contrast) => {
      view.contrast = contrast;
      /** @type {any[]} */
      const items = [];
      drawLanding(view, items, s, 0);
      return Math.hypot(items.at(-1).model[0], items.at(-1).model[1]);
    };
    expect(size(true)).toBeGreaterThan(size(false) * 1.2);
    expect(drawPrefs.flash).toBe(true);
  });

  it('draws nothing while the hero stands on the floor', () => {
    camView.on = false;
    const s = sim(SHAFT);
    Object.assign(s.hero, { x: 1.5, y: 3, state: 'ground' });
    /** @type {any[]} */
    const items = [];
    drawLanding(fakeView(), items, s, 0);
    expect(items).toEqual([]);
    expect(landingShown.on).toBe(false);
  });
});

describe('footprints of the last try (IN-29)', () => {
  /** Tracks the trail on each step until the hero stands again. @param {Sim} x */
  const back = (x) => {
    trackTrail(x);
    return x.hero.state === 'ground';
  };
  /** A walk right into live cables, back to the badge: the trail, step by step. */
  function failedTry() {
    const s = sim(room(30, [...fill(' ', 16, 18, 1, 2), ...fill('^', 16, 18, 1, 1)]));
    Object.assign(s.hero, { x: 3, y: 3 });
    s.checkpoint = { x: 3, y: 3 };
    let died = false;
    for (let i = 0; i < 600 && !died; i++) {
      step(s, input({ right: true }));
      trackTrail(s);
      died = s.events.some((e) => e.type === 'death');
    }
    return { s, died };
  }

  it('keeps the steps of the failed try, from the badge to where it went wrong', () => {
    const { s, died } = failedTry();
    expect(died).toBe(true);
    expect(trail.pending).toBe(true);
    expect(trail.shownN).toBeGreaterThan(5);
    expect(trail.shownN).toBeLessThanOrEqual(TRAIL.max);
    // Oldest first, left to right, ending at the rim of the pit.
    for (let j = 1; j < trail.shownN; j++)
      expect(trail.shown[j * 3]).toBeGreaterThan(trail.shown[(j - 1) * 3]);
    expect(trail.shown[(trail.shownN - 1) * 3]).toBeGreaterThan(14);
    // Nothing shows while the hero is down.
    /** @type {any[]} */
    const items = [];
    drawTrail(fakeView(), items, s);
    expect(items).toEqual([]);
    // Back at the badge: the prints show, each one an item.
    runUntil(s, IDLE, back, 120);
    expect(trail.since).toBeGreaterThanOrEqual(0);
    drawTrail(fakeView(), items, s);
    expect(items.length).toBeGreaterThan(5);
    expect(items.length).toBeLessThanOrEqual(TRAIL.max);
  });

  it('takes each print away as the hero walks past it, and all of them after a while', () => {
    const { s } = failedTry();
    runUntil(s, IDLE, back, 120);
    const view = fakeView();
    /** @param {number} frames */
    const count = (frames) => {
      for (let i = 0; i < frames; i++) {
        step(s, input({ right: true }));
        trackTrail(s);
      }
      /** @type {any[]} */
      const items = [];
      drawTrail(view, items, s);
      return items.length;
    };
    const first = count(0);
    const later = count(45);
    expect(later).toBeLessThan(first);
    // Standing still until the end of TRAIL.life: gone.
    for (let i = 0; i < TRAIL.life * 60 + 10; i++) {
      step(s, IDLE);
      trackTrail(s);
    }
    /** @type {any[]} */
    const items = [];
    drawTrail(view, items, s);
    expect(items).toEqual([]);
    expect(trail.since).toBe(-1);
  });

  it('starts over with a new run, and records without allocating', () => {
    failedTry();
    const live = trail.live,
      shown = trail.shown;
    const { s } = failedTry();
    expect(trail.live).toBe(live);
    expect(trail.shown).toBe(shown);
    // RV-24: the old run back at its badge, its prints on show...
    runUntil(s, IDLE, back, 120);
    expect(trail.since).toBeGreaterThanOrEqual(0);
    /** @type {any[]} */
    const before = [];
    drawTrail(fakeView(), before, s);
    expect(before.length).toBeGreaterThan(5);
    // ...then a new simulation (a restart): drawn before its first step, no trail of the
    // old one (the `trail.sim` guard); once tracked, none for either.
    const fresh = sim(room(30));
    Object.assign(fresh.hero, { x: 3, y: 3 });
    /** @type {any[]} */
    const items = [];
    drawTrail(fakeView(), items, fresh);
    expect(items).toEqual([]);
    trackTrail(fresh);
    expect(trail.shownN).toBe(0);
    expect(trail.pending).toBe(false);
    drawTrail(fakeView(), items, s);
    drawTrail(fakeView(), items, fresh);
    expect(items).toEqual([]);
    // The new run records in the same rings.
    for (let i = 0; i < 90; i++) {
      step(fresh, input({ right: true }));
      trackTrail(fresh);
    }
    expect(trail.count).toBeGreaterThan(3);
    expect(trail.live).toBe(live);
    expect(trail.shown).toBe(shown);
  });

  it('leaves no print in the air after a jump off a lift (RV-20)', () => {
    // A lift on the floor (x 10–12) rising to y 7; cables further right. Kévin walks on,
    // rides up, jumps off to the left, lands, then walks into the cables.
    const s = sim(
      room(30, [...fill(' ', 18, 20, 1, 2), ...fill('^', 18, 20, 1, 1)], {
        lifts: [{ x: 10, y: 3, top: 7, w: 2, period: 6 }],
      }),
    );
    Object.assign(s.hero, { x: 8, y: 3 });
    s.checkpoint = { x: 3, y: 3 };
    /** @param {import('./mechanics-kit.js').Input} inp @param {(x: Sim) => boolean} until */
    const play = (inp, until) => {
      for (let i = 0; i < 900 && !until(s); i++) {
        step(s, inp);
        trackTrail(s);
      }
    };
    play(input({ right: true }), (x) => Boolean(x.onLift));
    play(IDLE, (x) => x.hero.y > 5.5);
    const deck = s.hero.y;
    expect(deck).toBeGreaterThan(5.5);
    play(input({ left: true, jump: true }), (x) => x.hero.state === 'ground' && !x.onLift);
    expect(s.hero.y).toBe(3);
    play(input({ right: true }), (x) => x.hero.state === 'dead');
    play(IDLE, (x) => x.hero.state === 'ground');
    expect(trail.since).toBeGreaterThanOrEqual(0);
    /** @type {number[]} */
    const ys = [];
    for (let j = 0; j < trail.shownN; j++) ys.push(trail.shown[j * 3 + 1]);
    expect(ys.length).toBeGreaterThan(5);
    // Every print on the floor, none where the deck was at the jump.
    expect(ys.every((y) => y === 3)).toBe(true);
  });

  it('draws Kévin’s sneakers longer than Charline’s ballerinas', () => {
    /** @param {'kevin'|'charline'} hero */
    const sole = (hero) => {
      const s = sim(room(30, [...fill(' ', 16, 18, 1, 2), ...fill('^', 16, 18, 1, 1)]), hero);
      Object.assign(s.hero, { x: 3, y: 3 });
      for (let i = 0; i < 600 && s.hero.state !== 'dead'; i++) {
        step(s, input({ right: true }));
        trackTrail(s);
      }
      runUntil(s, IDLE, back, 120);
      /** @type {any[]} */
      const items = [];
      drawTrail(fakeView(), items, s);
      return items[0].model[0];
    };
    expect(sole('kevin')).toBeGreaterThan(sole('charline'));
  });
});

/** Relative luminance of a tint (clamped to 1, as the screen shows it). @param {number[]} c */
const lum = (c) =>
  0.2126 * Math.min(1, c[0]) + 0.7152 * Math.min(1, c[1]) + 0.0722 * Math.min(1, c[2]);
/** WCAG contrast ratio of two tints. @param {number[]} a @param {number[]} b */
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe('tour 14 checks: lifts, the edge, the banner, the prints', () => {
  /** Every ledge a lift docks at (as tests/lifts.test.js finds them). @param {any} level */
  function docks(level) {
    /** @type {number[]} */
    const FLOORS = [TILE.SOLID, TILE.LOOSE, TILE.CRATE];
    /** @type {number[]} */
    const WALLS = [TILE.SOLID, TILE.CRATE];
    const probe = createSim(level, 'kevin');
    /** @type {{li: number, end: number, side: number, c: number, period: number}[]} */
    const out = [];
    (level.lifts ?? []).forEach((/** @type {any} */ l, /** @type {number} */ li) => {
      const w = l.w ?? 2;
      for (const end of [l.y, l.top]) {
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
          if (c !== undefined) out.push({ li, end, side, c, period: l.period ?? 5 });
        }
      }
    });
    return out;
  }

  it('never shows the red cross on a walk onto a lift that ends riding it (QA-10)', () => {
    // GP-9 steps the hero onto a deck up to half a tile above the feet, from the side:
    // the probe must follow the same rule, or the cross shows over the cables just
    // before the hero rides on (49 of 1 318 walk-ons at aa4cc06).
    const IDLE_IN = input();
    const lies = [];
    let rides = 0;
    for (const level of LEVELS)
      for (const d of docks(level))
        for (const hero of /** @type {const} */ (['kevin', 'charline']))
          for (let ph = 0; ph < d.period; ph += d.period / 40) {
            const s = createSim(level, hero);
            s.doorOpen = true;
            s.assist = true;
            while (s.time < 2 * d.period + ph - 1 / 120) step(s, IDLE_IN);
            const deck = s.things.filter((t) => t.kind === 'lift')[d.li];
            Object.assign(s.hero, {
              x: d.side > 0 ? d.c + 0.02 : d.c + 1 - HERO.w - 0.02,
              y: d.end,
              vx: 0,
              vy: 0,
              state: 'ground',
              invuln: 0,
              fallFrom: d.end,
            });
            s.onLift = null;
            const walk = input({ left: d.side > 0, right: d.side < 0 });
            let red = false;
            for (let i = 0; i < 150 && !s.deaths; i++) {
              const p = landingProbe(s);
              if (markShown(p) && p.cost === 'lethal') red = true;
              const was = s.onLift;
              step(s, i < 40 ? walk : IDLE_IN);
              if (!was && s.onLift === deck) {
                rides++;
                if (red) lies.push(`${level.id} lift ${d.li} ${hero} ${ph.toFixed(2)} s`);
                break;
              }
            }
          }
    expect(rides).toBeGreaterThan(500);
    expect(lies, `${lies.length} of ${rides}`).toEqual([]);
  });

  /** A hero falling into the void, the view above (the cross held on its bottom edge). */
  function overVoid() {
    const open = sim(room(20, [...fill(' ', 8, 10, 0, 2)], { open: true }));
    Object.assign(open.hero, { x: 8.7, y: 3, state: 'air', fallFrom: 3, vx: 0, vy: 0 });
    Object.assign(camView, { on: true, x: 9, y: 6, hw: 8, hh: 4.5 });
    return open;
  }

  it('holds the cross on the edge on a dark plate with a light rim, over a « further down » chevron (AV-23)', () => {
    const s = overVoid();
    /** @type {any[]} */
    const items = [];
    drawLanding(fakeView(), items, s, 0);
    camView.on = false;
    expect(landingShown.edge).toBe(true);
    // The two plates (thin in z, wide and tall) behind the marks, the rim the larger one.
    const plates = items
      .filter((it) => Math.abs(it.model[10]) < 0.05 && Math.abs(it.model[0]) > 0.5)
      .sort((a, b) => b.model[0] - a.model[0]);
    expect(plates.length).toBe(2);
    const [rim, plate] = plates;
    expect(rim.model[14]).toBeLessThan(plate.model[14]);
    const bars = items.filter((it) => !plates.includes(it));
    for (const b of bars) expect(b.model[14]).toBeGreaterThan(plate.model[14]);
    // The cross and the chevron under it: four bars, the chevron light and lower.
    expect(bars.length).toBe(4);
    const red = bars.filter((b) => b.tint[0] > 10 * b.tint[1]);
    const light = bars.filter((b) => b.tint[1] > 1);
    expect(red.length).toBe(2);
    expect(light.length).toBe(2);
    expect(Math.max(...light.map((b) => b.model[13]))).toBeLessThan(
      Math.min(...red.map((b) => b.model[13])),
    );
    // Contrast ≥ 3:1: the cross on its plate, the rim against the plate (any background
    // then meets one of them).
    expect(contrast(red[0].tint, plate.tint)).toBeGreaterThanOrEqual(3);
    expect(contrast(rim.tint, plate.tint)).toBeGreaterThanOrEqual(3);
  });

  it('rises above the help banner at the bottom of the screen (AV-24)', () => {
    const s = overVoid();
    drawLanding(fakeView(), [], s, 0);
    const low = landingShown.y;
    screenBands.bottom = 0.15;
    drawLanding(fakeView(), [], s, 0);
    screenBands.bottom = 0;
    camView.on = false;
    // Over the banner's top (a share of the view's height), the plate's half height spare.
    expect(landingShown.y).toBeGreaterThanOrEqual(6 - 4.5 + 0.15 * 9 + 0.5);
    expect(landingShown.y).toBeGreaterThan(low);
  });

  it('draws the prints raised and coloured, never like the white floor markings (IN-29)', () => {
    const s = sim(room(30, [...fill(' ', 16, 18, 1, 2), ...fill('^', 16, 18, 1, 1)]));
    Object.assign(s.hero, { x: 3, y: 3 });
    for (let i = 0; i < 600 && s.hero.state !== 'dead'; i++) {
      step(s, input({ right: true }));
      trackTrail(s);
    }
    for (let i = 0; i < 120 && s.hero.state !== 'ground'; i++) {
      step(s, IDLE);
      trackTrail(s);
    }
    /** @type {any[]} */
    const items = [];
    drawTrail(fakeView(), items, s);
    expect(items.length).toBeGreaterThan(5);
    for (const it of items) {
      // Raised: their edge shows on a floor seen almost edge-on.
      expect(it.model[5]).toBeGreaterThanOrEqual(0.05);
      // Coloured: far from white (blue well above red).
      expect(it.tint[2]).toBeGreaterThan(2 * it.tint[0]);
      // In front of the hero's plane.
      expect(it.model[14]).toBeGreaterThan(0.2);
    }
  });
});
