import { describe, expect, it } from 'vitest';
import {
  LANDING_MARK,
  TRAIL,
  camView,
  drawLanding,
  drawPrefs,
  drawTrail,
  landingShown,
  trackTrail,
  trail,
} from '../src/app/draw-things.js';
import { FLIGHT, LANDED, LANDING, landingProbe, markShown } from '../src/game/landing.js';
import { HERO, step } from '../src/game/sim.js';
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
    // A new simulation (a restart): no trail of the old one.
    const fresh = sim(room(30));
    trackTrail(fresh);
    expect(trail.shownN).toBe(0);
    expect(trail.pending).toBe(false);
    /** @type {any[]} */
    const items = [];
    drawTrail(fakeView(), items, s);
    expect(items).toEqual([]);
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
