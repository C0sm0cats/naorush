import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { LEVELS } from '../src/data/levels/index.js';
import { HERO, createSim, dropAhead, slabDrop, step } from '../src/game/sim.js';
import { landingProbe } from '../src/game/landing.js';
import { fallEnd, lethalEdges } from '../src/game/traps.js';
import { solve } from '../src/game/solver.js';
import { TILE, ceilingThreat, solid, tileAt } from '../src/game/world.js';
import { IDLE, fill, input, room, sim } from './mechanics-kit.js';
import {
  Camera,
  cameraTarget,
  dropLook,
  fallLook,
  followHeight,
  portraitLead,
  topReach,
  viewHeight,
} from '../src/app/camera.js';
import { ROOFTOP } from '../src/data/levels/rooftop.js';

// staging.js reads navigator at load (the fight framing of the GP-5 routes).
globalThis.navigator ??= /** @type {Navigator} */ ({ webdriver: false });
const { fightFocus } = await import('../src/app/staging.js');

const FOV = (30 * Math.PI) / 180;
const LEVEL = { w: 100, h: 12 };
/** Visible height of the camera once it has settled (tiles). */
const visible = (/** @type {Camera} */ cam) => 2 * cam.dist * Math.tan(FOV / 2);

/**
 * Lets the camera settle on a framing.
 * @param {number} aspect
 * @param {{x: number, y: number, facing: number, visH?: number, low?: number, peek?: number, drop?: number | null}} focus
 */
function settle(aspect, focus, bounds = LEVEL) {
  const cam = new Camera();
  cam.snap(focus.x, focus.y);
  let out = cam.update(1 / 60, aspect, focus, bounds);
  for (let i = 0; i < 240; i++) out = cam.update(1 / 60, aspect, focus, bounds);
  return { cam, out };
}

describe('follow camera framing', () => {
  it('keeps the landscape framing unchanged', () => {
    expect(followHeight(16 / 9, 12)).toBe(8.2);
    expect(followHeight(863 / 360, 12)).toBe(8.2);
  });

  it('frames the hero as big on an upright phone (412×915) as on a wide screen', () => {
    const aspect = 412 / 915;
    const visH = followHeight(aspect, 12);
    expect(visH * aspect).toBeCloseTo(4.7, 5);
    // The hero's share of the screen height matches the wide framing's (within 25 %).
    expect(8.2 / visH).toBeGreaterThan(0.75);
    const { cam } = settle(aspect, { x: 40, y: 3, facing: 1 });
    expect(visible(cam) * aspect).toBeCloseTo(visH * aspect, 1);
  });

  it('never frames closer than the old upright framing, nor taller than the level', () => {
    expect(followHeight(0.95, 12)).toBeGreaterThanOrEqual(7.4);
    expect(followHeight(0.2, 12)).toBeLessThanOrEqual(12);
    expect(followHeight(0.2, 30)).toBeCloseTo(4.7 / 0.2, 5);
  });

  it('widens boss shots and close-ups on an upright phone, not on a wide screen', () => {
    const aspect = 412 / 915;
    for (const visH of [5.2, 6.4, 6.6, 7.4]) {
      const h = viewHeight(aspect, 12, { facing: 0, visH });
      expect(h * aspect).toBeGreaterThanOrEqual(5.5);
      expect(h).toBeLessThanOrEqual(12 + 2);
      expect(viewHeight(16 / 9, 12, { facing: 0, visH })).toBe(visH);
    }
    // A shot that already pulls back further is kept.
    expect(viewHeight(aspect, 12, { facing: 0, visH: 13.9 })).toBe(13.9);
    // The gallery close-up (facing 0, no override) stays close.
    expect(viewHeight(aspect, 12, { facing: 0 })).toBe(3.2);
  });

  it('pins a view taller than the room under the ceiling, centres it outdoors', () => {
    const aspect = 412 / 915;
    const visH = 13.6;
    const low = cameraTarget(aspect, visH, { x: 40, y: 1, facing: 1 }, LEVEL);
    const high = cameraTarget(aspect, visH, { x: 40, y: 10, facing: 1 }, LEVEL);
    expect(low[1]).toBeCloseTo(high[1], 5);
    expect(low[1] + topReach(visH / 2 / Math.tan(FOV / 2))).toBeLessThanOrEqual(LEVEL.h);
    const open = { ...LEVEL, sky: 4 };
    const a = cameraTarget(aspect, 18, { x: 40, y: 1, facing: 1 }, open);
    const b = cameraTarget(aspect, 18, { x: 40, y: 10, facing: 1 }, open);
    expect(a[1]).toBeCloseTo(b[1], 5);
    expect(a[1] + 9).toBeGreaterThan(open.h);
  });

  it('never shows the sky above the ceiling indoors (GP-3)', () => {
    for (const aspect of [412 / 915, 16 / 9, 863 / 360]) {
      for (const levelH of [12, 24]) {
        const bounds = { w: 100, h: levelH };
        const { cam, out } = settle(aspect, { x: 40, y: levelH - 3, facing: 1 }, bounds);
        // Top edge of the screen on the front of the building.
        expect(cam.y + topReach(cam.dist)).toBeLessThanOrEqual(levelH - 0.3);
        expect(out.eye[1]).toBeLessThan(levelH);
      }
    }
    // A director's low-angle entrance looks up: still under the ceiling.
    const { cam } = settle(16 / 9, { x: 40, y: 9, facing: 0, visH: 5.2, low: 1 });
    expect(cam.y + topReach(cam.dist, cam.low)).toBeLessThanOrEqual(LEVEL.h - 0.3);
  });

  it('may rise into the open sky on an open-air stage', () => {
    const bounds = { w: 100, h: 12, sky: 4 };
    const { cam } = settle(16 / 9, { x: 40, y: 10, facing: 1 }, bounds);
    expect(cam.y + topReach(cam.dist)).toBeGreaterThan(12);
  });

  it('keeps the sky out while zooming out from a snap', () => {
    const cam = new Camera();
    cam.snap(40, 12);
    for (let i = 0; i < 60; i++) {
      cam.update(1 / 60, 412 / 915, { x: 40, y: 9, facing: 1 }, LEVEL);
      expect(cam.y + topReach(cam.dist)).toBeLessThanOrEqual(LEVEL.h - 0.3);
    }
  });

  it('follows the hero vertically when the level is taller than the view', () => {
    const a = cameraTarget(16 / 9, 8.2, { x: 40, y: 2, facing: 1 }, LEVEL);
    const b = cameraTarget(16 / 9, 8.2, { x: 40, y: 7, facing: 1 }, LEVEL);
    expect(b[1]).toBeGreaterThan(a[1]);
  });

  it('leads further ahead on an upright phone, three tiles and more in view ahead', () => {
    const aspect = 412 / 915;
    const visH = followHeight(aspect, 12);
    const ahead = cameraTarget(aspect, visH, { x: 40, y: 3, facing: 1 }, LEVEL)[0] - 40;
    // Short of leaving the hero's back within 15 % of the edge (AV-22).
    expect(ahead).toBeCloseTo(
      Math.min(1.5, visH * aspect * 0.3, visH * aspect * 0.345 - HERO.w / 2),
      5,
    );
    expect(ahead + (visH * aspect) / 2 - 0.31).toBeGreaterThan(3.3);
    const wide = cameraTarget(16 / 9, 8.2, { x: 40, y: 3, facing: 1 }, LEVEL)[0] - 40;
    expect(wide).toBeCloseTo(Math.min(2.5, 8.2 * (16 / 9) * 0.12), 5);
    expect(cameraTarget(aspect, visH, { x: 40, y: 3, facing: -1 }, LEVEL)[0]).toBeLessThan(40);
  });

  it('never shows outside the building at either end', () => {
    for (const aspect of [412 / 915, 16 / 9, 863 / 360]) {
      const visH = followHeight(aspect, 12);
      const half = (visH * aspect) / 2;
      const [l] = cameraTarget(aspect, visH, { x: 0, y: 3, facing: -1 }, LEVEL);
      const [r] = cameraTarget(aspect, visH, { x: 100, y: 3, facing: 1 }, LEVEL);
      expect(l - half).toBeGreaterThanOrEqual(-0.5 - 1e-9);
      expect(r + half).toBeLessThanOrEqual(100.5 + 1e-9);
    }
  });

  it('settles on the target and returns finite matrices', () => {
    const { cam, out } = settle(412 / 915, { x: 40, y: 3, facing: 1 });
    const [tx, ty] = cameraTarget(412 / 915, visible(cam), { x: 40, y: 3, facing: 1 }, LEVEL);
    expect(cam.x).toBeCloseTo(tx, 2);
    expect(cam.y).toBeCloseTo(ty, 2);
    expect([...out.viewProj].every(Number.isFinite)).toBe(true);
  });
});

describe('vertical anticipation', () => {
  it('does not look down for jumps, does for long falls', () => {
    expect(fallLook(-11)).toBe(0);
    expect(fallLook(5)).toBe(0);
    expect(fallLook(-16)).toBeLessThan(-0.9);
    expect(fallLook(-22)).toBeCloseTo(-2.2, 5);
  });

  it('looks down while the hero falls down a tall shaft, back once landed', () => {
    const bounds = { w: 100, h: 40 };
    const aspect = 412 / 915;
    const cam = new Camera();
    cam.snap(40, 32);
    let y = 30;
    for (let i = 0; i < 30; i++) cam.update(1 / 60, aspect, { x: 40, y, facing: 1 }, bounds);
    for (let i = 0; i < 45; i++) {
      y -= 20 / 60;
      cam.update(1 / 60, aspect, { x: 40, y, facing: 1 }, bounds);
    }
    expect(cam.vy).toBeLessThan(-15);
    // The hero, falling at 20 tiles/s, stays well clear of the bottom edge.
    const visH = followHeight(aspect, 40);
    expect(y - (cam.y - visH / 2)).toBeGreaterThan(2);
    for (let i = 0; i < 120; i++) cam.update(1 / 60, aspect, { x: 40, y, facing: 1 }, bounds);
    expect(fallLook(cam.vy)).toBe(0);
    expect(Math.abs(cam.vy)).toBeLessThan(0.1);
  });

  it('looks up or down when the hero asks, inside the building', () => {
    const bounds = { w: 100, h: 30 };
    const plain = settle(16 / 9, { x: 40, y: 12, facing: 1 }, bounds).cam.y;
    const up = settle(16 / 9, { x: 40, y: 12, facing: 1, peek: 1 }, bounds).cam.y;
    const down = settle(16 / 9, { x: 40, y: 12, facing: 1, peek: -1 }, bounds).cam.y;
    expect(up - plain).toBeGreaterThan(2);
    expect(plain - down).toBeGreaterThan(2);
    const { cam } = settle(16 / 9, { x: 40, y: 25, facing: 1, peek: 1 }, bounds);
    expect(cam.y + topReach(cam.dist)).toBeLessThanOrEqual(bounds.h - 0.3);
  });

  it('still shows more when pinned under the ceiling, and down to the bottom of a shaft (QA)', () => {
    // Parking top floor (x 72, y 8): the view already touches the ceiling.
    const plain = settle(16 / 9, { x: 40, y: 8, facing: 1 }).cam;
    const up = settle(16 / 9, { x: 40, y: 8, facing: 1, peek: 1 }).cam;
    expect(visible(up)).toBeGreaterThan(visible(plain) * 1.2);
    expect(up.y + topReach(up.dist)).toBeLessThanOrEqual(LEVEL.h - 0.3);
    // A shaft: standing at y 15 of a tall level, the floor 6 tiles down comes into view.
    const tall = { w: 100, h: 30 };
    for (const aspect of [16 / 9, 863 / 360, 412 / 915]) {
      const { cam } = settle(aspect, { x: 40, y: 15, facing: 1, peek: -1 }, tall);
      expect(cam.y - visible(cam) / 2).toBeLessThan(15 - 6);
    }
  });

  it('ignores cuts (respawn, teleport)', () => {
    const cam = new Camera();
    cam.snap(40, 20);
    cam.update(1 / 60, 16 / 9, { x: 40, y: 20, facing: 1 }, { w: 100, h: 40 });
    cam.update(1 / 60, 16 / 9, { x: 40, y: 3, facing: 1 }, { w: 100, h: 40 });
    expect(cam.vy).toBe(0);
  });
});

describe('low camera angle', () => {
  it('lowers the eye below the target when asked, and back up after', () => {
    const { cam, out } = settle(16 / 9, { x: 40, y: 3, facing: 0, visH: 6.4, low: 1 });
    expect(out.eye[1]).toBeLessThan(cam.y);
    for (let i = 0; i < 240; i++)
      cam.update(1 / 60, 16 / 9, { x: 40, y: 3, facing: 0, visH: 6.4 }, LEVEL);
    expect(cam.out.eye[1]).toBeGreaterThan(cam.y);
  });
});

/** Screen height (NDC, -1 bottom to 1 top) of a world point at z = 0. @param {Float32Array} m @param {number} x @param {number} y */
function ndcY(m, x, y) {
  return (m[1] * x + m[5] * y + m[13]) / (m[3] * x + m[7] * y + m[15]);
}

/** Screen height (NDC) of a world point at any depth. @param {Float32Array} m @param {number[]} p */
function ndc3(m, [x, y, z]) {
  return (m[1] * x + m[5] * y + m[9] * z + m[13]) / (m[3] * x + m[7] * y + m[11] * z + m[15]);
}

/**
 * HUD band of a phone on its side (844×390, measured): 12 px inset (style.css `.hud`)
 * plus a 44 px pill row, out of 390 px.
 */
const PHONE = 844 / 390;
const PHONE_HUD = 56 / 390;
/** Pixels from the top of a 390-px-high screen. @param {number} ndc */
const px = (ndc) => ((1 - ndc) / 2) * 390;

describe('a phone on its side frames under the HUD (AV-6)', () => {
  // Rooftop, Toit végétalisé (?stage=4&room=5): the hero on the roof at x 105.5, the
  // high bridge's walkway at y 8 (x 103–116) with a wheeled chair on it (x 115.5).
  const roof = sim(ROOFTOP, 'kevin');
  const BOUNDS = { w: roof.w, h: roof.h, sky: 4 };
  /** main.js frames the hero 1.1 tiles higher on touch screens (touchLift). */
  const focus = { x: 105.5 + HERO.w / 2, y: 3 - 1.1, facing: 1 };
  /** @param {number} hud */
  function roofView(hud) {
    const cam = new Camera();
    cam.hud = hud;
    cam.snap(focus.x, focus.y);
    let out = cam.update(1 / 60, PHONE, focus, BOUNDS);
    for (let i = 0; i < 240; i++) out = cam.update(1 / 60, PHONE, focus, BOUNDS);
    return { cam, m: out.viewProj };
  }

  it('shows the high bridge and its chair below the HUD band, the hero above the pads', () => {
    expect(roof.things.some((t) => t.kind === 'chair' && t.x === 115.5 && t.y === 8)).toBe(true);
    const { m } = roofView(PHONE_HUD);
    const band = PHONE_HUD * 390;
    // The walkway's top, front and back, and the top of the chair (1.15 tall, z -0.15).
    for (const p of [
      [110, 8, 1.4],
      [110, 8, -1.4],
      [115.5, 9.15, -0.15],
    ])
      expect(px(ndc3(m, p)), `${p}`).toBeGreaterThan(band);
    // The chair is inside the screen sideways, the hero's feet above the touch pads (80 px).
    const chairX =
      (m[0] * 115.5 + m[4] * 8 + m[8] * -0.15 + m[12]) /
      (m[3] * 115.5 + m[7] * 8 + m[11] * -0.15 + m[15]);
    expect(Math.abs(chairX)).toBeLessThan(0.95);
    expect(px(ndc3(m, [focus.x, 3, 0]))).toBeLessThan(390 - 80);
  });

  it('ignores the band upright and in boss shots, keeps the landscape framing without one', () => {
    for (const [aspect, f] of /** @type {const} */ ([
      [412 / 915, focus],
      [PHONE, { ...focus, facing: 0, visH: 7.4 }],
    ])) {
      const a = settle(aspect, f, BOUNDS).cam;
      const cam = new Camera();
      cam.hud = PHONE_HUD;
      cam.snap(f.x, f.y);
      for (let i = 0; i < 241; i++) cam.update(1 / 60, aspect, f, BOUNDS);
      expect([cam.x, cam.y, cam.dist]).toEqual([a.x, a.y, a.dist]);
    }
    expect(visible(roofView(0).cam)).toBeCloseTo(8.2, 3);
  });
});

describe('falls into the void (JN-4)', () => {
  it('keeps a falling hero on screen until the death', () => {
    // An open-air stage (the void under the map) with a hole at columns 10–17, as on the roof.
    const def = room(24, [['S', 4, 3], ...fill(' ', 10, 17, 0, 2)], { open: true });
    const BOUNDS = { w: 24, h: 12, sky: 4 };
    for (const hero of /** @type {const} */ (['kevin', 'charline']))
      for (const aspect of [16 / 9, 863 / 360, 412 / 915]) {
        const s = sim(def, hero);
        const cam = new Camera();
        // A phone on its side frames under its HUD band (AV-6): the fall still shows.
        if (aspect > 2) cam.hud = PHONE_HUD;
        cam.snap(s.hero.x, s.hero.y + 1);
        let dead = -1;
        let lowest = Infinity;
        for (let f = 0; f < 400 && (dead < 0 || f < dead + 40); f++) {
          const h0 = s.hero.state;
          step(s, h0 === 'dead' ? IDLE : input(h0 === 'air' ? { down: true } : { right: true }));
          const h = s.hero;
          if (dead < 0 && h.state === 'dead') dead = f;
          const x = h.x + HERO.w / 2;
          // The look ahead at the rim (GP-6) as main.js feeds it.
          const focus = { x, y: h.y, facing: h.facing, drop: dropAhead(s) };
          const { viewProj } = cam.update(1 / 60, aspect, focus, BOUNDS);
          // Feet and head both in the frame, every step of the fall and of the pause.
          const feet = ndcY(viewProj, x, h.y);
          const head = ndcY(viewProj, x, h.y + HERO.h);
          lowest = Math.min(lowest, feet);
          expect(
            feet,
            `${hero} ${aspect.toFixed(2)} step ${f}, y ${h.y.toFixed(2)}`,
          ).toBeGreaterThan(-0.95);
          expect(head, `${hero} ${aspect.toFixed(2)} step ${f}`).toBeLessThan(0.95);
        }
        expect(dead, hero).toBeGreaterThan(0);
        expect(s.hero.y).toBeLessThan(0);
      }
  });

  it('frames a hero on the floor as before (the floor stays at the bottom)', () => {
    for (const aspect of [16 / 9, 412 / 915]) {
      const { cam } = settle(aspect, { x: 40, y: 3, facing: 1 });
      const [, ty] = cameraTarget(aspect, visible(cam), { x: 40, y: 3, facing: 1 }, LEVEL);
      expect(cam.y).toBeCloseTo(ty, 3);
    }
  });
});

/** Screen x (NDC, -1 left to 1 right) of a world point at z = 0. @param {Float32Array} m @param {number} x @param {number} y */
function ndcX(m, x, y) {
  return (m[0] * x + m[4] * y + m[12]) / (m[3] * x + m[7] * y + m[15]);
}

describe('the bottom of a drop shows before the jump (GP-6)', () => {
  const PC = 16 / 9;
  const UPRIGHT = 412 / 915;

  it('finds live cables, a long drop or the void ahead, nothing on a floor or a step down', () => {
    // A cable pit at columns 8–9 (cables at y 0, its rim at y 3), a 1-tile step down at 14.
    const def = room(24, [
      ['S', 3, 3],
      ...fill(' ', 8, 9, 1, 2),
      ...fill('^', 8, 9, 0, 0),
      ...fill(' ', 14, 22, 2, 2),
    ]);
    const s = sim(def);
    Object.assign(s.hero, { x: 4, y: 3, facing: 1 });
    expect(dropAhead(s), 'four tiles from the rim').toBe(null);
    Object.assign(s.hero, { x: 5.6 });
    expect(dropAhead(s), 'at the rim, facing the pit').toBe(0.5);
    Object.assign(s.hero, { facing: -1 });
    expect(dropAhead(s), 'back to the pit').toBe(null);
    Object.assign(s.hero, { x: 12.5, facing: 1 });
    expect(dropAhead(s), 'a step down').toBe(null);
    Object.assign(s.hero, { x: 8.2, y: 4.5, state: 'air' });
    expect(dropAhead(s), 'in the air over the pit').toBe(0.5);
    Object.assign(s.hero, { x: 3, y: 4.5, facing: -1 });
    expect(dropAhead(s), 'a hop over the floor').toBe(null);
    Object.assign(s.hero, { state: 'dead' });
    expect(dropAhead(s), 'dead').toBe(null);
    const open = sim(room(24, [['S', 3, 3], ...fill(' ', 10, 17, 0, 2)], { open: true }));
    Object.assign(open.hero, { x: 8.5, facing: 1 });
    expect(dropAhead(open), 'the void').toBe(-1);
    // High above the void, the look stops five tiles down (no zoom for a bottomless drop).
    Object.assign(open.hero, { x: 11, y: 9, state: 'air' });
    expect(dropAhead(open), 'high over the void').toBe(4);
    // A drop of more than four tiles to a floor, safe or not, shows too (the roof).
    const deep = sim(room(24, [['S', 3, 8], ...fill('#', 1, 9, 3, 7)]));
    Object.assign(deep.hero, { x: 8.6, y: 8, facing: 1 });
    expect(dropAhead(deep)).toBe(3);
  });

  it('shows the bottom of every deep cable pit from its rim, on a PC', () => {
    // Every run of cables with a rim beside it, three tiles or more above them (A3).
    let pits = 0;
    for (const L of LEVELS) {
      const s = sim(L);
      const bounds = { w: s.w, h: s.h, sky: L.theme === 'rooftop' ? 4 : 0 };
      for (let r = 0; r < s.h; r++)
        for (let x0 = 0; x0 < s.w; x0++) {
          if (tileAt(s, x0, r) !== TILE.HAZARD || tileAt(s, x0 - 1, r) === TILE.HAZARD) continue;
          let x1 = x0;
          while (tileAt(s, x1 + 1, r) === TILE.HAZARD) x1++;
          for (const [side, col] of [
            [1, x0 - 1],
            [-1, x1 + 1],
          ]) {
            let y = r;
            while (y < s.h && !solid(s, col, y)) y++;
            if (y >= s.h) continue;
            while (y < s.h && solid(s, col, y)) y++;
            if (y - (r + 1) < 3) continue;
            pits++;
            const x = col + 0.5 - side * 0.3;
            Object.assign(s.hero, {
              x: x - HERO.w / 2,
              y,
              vx: 0,
              vy: 0,
              facing: side,
              state: 'ground',
            });
            const tag = `${L.id} rim ${col},${y}`;
            for (const [aspect, lift] of [
              [PC, 0],
              [UPRIGHT, 1.1],
            ]) {
              const focus = { x, y: y - lift, facing: side, drop: dropAhead(s) };
              const { out } = settle(aspect, focus, bounds);
              const m = out.viewProj;
              const bx = side > 0 ? x0 + 0.5 : x1 + 0.5;
              expect(
                Math.abs(ndcY(m, bx, r + 0.7)),
                `${tag} ${aspect.toFixed(2)}: bottom`,
              ).toBeLessThan(1.05);
              expect(
                Math.abs(ndcX(m, bx, r + 0.7)),
                `${tag} ${aspect.toFixed(2)}: bottom`,
              ).toBeLessThan(1.05);
              // The hero, head to feet, stays in.
              expect(ndcY(m, x, y + HERO.h), `${tag}: head`).toBeLessThan(0.95);
              expect(ndcY(m, x, y), `${tag}: feet`).toBeGreaterThan(-0.95);
            }
          }
        }
    }
    // 12 since tour 14: one deep cable pit became a one-step well under a lift (IN-24).
    expect(pits).toBeGreaterThanOrEqual(12);
  });

  it('shows the cables of every deep pit above the touch pads on an upright phone (AV-21)', () => {
    // The pads' top edge: 845 px up from the bottom of a 915-px-high screen (Pixel 7).
    const padTop = -1 + (2 * (915 - 845)) / 915;
    let pits = 0;
    for (const L of LEVELS) {
      const s = sim(L);
      const bounds = { w: s.w, h: s.h, sky: L.theme === 'rooftop' ? 4 : 0 };
      for (let r = 0; r < s.h; r++)
        for (let x0 = 0; x0 < s.w; x0++) {
          if (tileAt(s, x0, r) !== TILE.HAZARD || tileAt(s, x0 - 1, r) === TILE.HAZARD) continue;
          let x1 = x0;
          while (tileAt(s, x1 + 1, r) === TILE.HAZARD) x1++;
          for (const [side, col] of [
            [1, x0 - 1],
            [-1, x1 + 1],
          ]) {
            let y = r;
            while (y < s.h && !solid(s, col, y)) y++;
            if (y >= s.h) continue;
            while (y < s.h && solid(s, col, y)) y++;
            if (y - (r + 1) < 3) continue;
            pits++;
            const x = col + 0.5 - side * 0.3;
            Object.assign(s.hero, {
              x: x - HERO.w / 2,
              y,
              vx: 0,
              vy: 0,
              facing: side,
              state: 'ground',
            });
            const tag = `${L.id} rim ${col},${y}`;
            const focus = { x, y: y - 1.1, facing: side, drop: dropAhead(s), pads: 1.1 };
            const { cam, out } = settle(UPRIGHT, focus, bounds);
            const m = out.viewProj;
            const bx = side > 0 ? x0 + 0.5 : x1 + 0.5;
            // The live top of the cables shows over the pads (the two 8-tile pits, head
            // kept under the HUD, show their upper half only).
            expect(ndcY(m, bx, r + 1), `${tag}: cables over the pads`).toBeGreaterThan(padTop);
            if (y - r < 8)
              expect(ndcY(m, bx, r + 0.5), `${tag}: cables over the pads`).toBeGreaterThan(padTop);
            expect(ndcY(m, x, y + HERO.h), `${tag}: head`).toBeLessThan(0.95);
            // No zoom for it (RA-8).
            expect(visible(cam)).toBeCloseTo(followHeight(UPRIGHT, s.h + bounds.sky), 1);
            // Turned round on the rim for 2 s (RV-11): the cables stay over the pads.
            s.hero.facing = -side;
            const back = { ...focus, facing: -side, drop: dropAhead(s) };
            for (let i = 0; i < 120; i++) cam.update(1 / 60, UPRIGHT, back, bounds);
            expect(ndcY(m, bx, r + 1), `${tag}: turned round`).toBeGreaterThan(padTop);
          }
        }
    }
    // 12 since tour 14: one deep cable pit became a one-step well under a lift (IN-24).
    expect(pits).toBeGreaterThanOrEqual(12);
  });

  it('frames as before away from a drop, and looks no further than needed', () => {
    expect(dropLook(null, 3, 8.2)).toBe(0);
    expect(dropLook(undefined, 3, 8.2)).toBe(0);
    // A bottom already in view: no look down.
    expect(dropLook(2, 3, 8.2)).toBeCloseTo(0, 9);
    // A deep one: the camera looks down, never so far the hero's head leaves.
    expect(dropLook(-5, 8, 8.2)).toBeLessThan(0);
    expect(dropLook(-5, 8, 8.2) + 2.2 + 4.1).toBeGreaterThan(HERO.h);
    const flat = settle(PC, { x: 40, y: 3, facing: 1 });
    const same = settle(PC, { x: 40, y: 3, facing: 1, drop: null });
    expect(same.cam.y).toBeCloseTo(flat.cam.y, 6);
    expect(visible(same.cam)).toBeCloseTo(visible(flat.cam), 6);
  });

  it('lets a peek win over the drop, and leaves boss shots alone', () => {
    const peek = settle(PC, { x: 40, y: 8, facing: 1, peek: 1, drop: 0.5 });
    const up = settle(PC, { x: 40, y: 8, facing: 1, peek: 1 });
    expect(peek.cam.y).toBeCloseTo(up.cam.y, 6);
    const shot = settle(PC, { x: 40, y: 8, facing: 1, visH: 9, drop: 0.5 });
    const plain = settle(PC, { x: 40, y: 8, facing: 1, visH: 9 });
    expect(shot.cam.y).toBeCloseTo(plain.cam.y, 6);
  });

  /**
   * Every rim of every stage where the hero, facing out, sees a drop to show (QA-8):
   * settled facing it, then turned round on the spot (and back), the view stays put,
   * even with a shallower drop behind; walking away from the rim, it comes back up.
   * On a touch screen the followed height is lowered by the pads (main.js touchLift).
   * @param {number} aspect @param {number} pads
   */
  function turnAtRims(aspect, pads) {
    let rims = 0;
    for (const L of LEVELS) {
      const s = sim(L);
      const bounds = { w: s.w, h: s.h, sky: L.theme === 'rooftop' ? 4 : 0 };
      for (let y = 1; y < s.h; y++)
        for (let col = 1; col < s.w - 1; col++) {
          if (!solid(s, col, y - 1) || solid(s, col, y) || solid(s, col, y + 1)) continue;
          for (const side of [1, -1]) {
            if (solid(s, col + side, y - 1) || solid(s, col + side, y)) continue;
            const x = col + 0.5 + side * 0.2;
            const place = (/** @type {number} */ hx, /** @type {number} */ facing) => {
              Object.assign(s.hero, { x: hx - HERO.w / 2, y, vx: 0, vy: 0, facing });
              s.hero.state = 'ground';
              return { x: hx, y: y - pads, facing, drop: dropAhead(s), pads };
            };
            const back = place(x, -side);
            const out = place(x, side);
            if (out.drop === null) continue;
            // A ledge with a drop each side: the deeper one shows (settle on it first).
            if (back.drop !== null && back.drop < out.drop) continue;
            rims++;
            const tag = `${L.id} rim ${col},${y} facing ${side}`;
            const cam = new Camera();
            cam.snap(x, y - pads);
            for (let i = 0; i < 240; i++) cam.update(1 / 60, aspect, out, bounds);
            const y0 = cam.y;
            const h0 = visible(cam);
            let worst = 0;
            // Turned round for 2 s, then facing the drop again for 2 s.
            for (const focus of [back, out])
              for (let i = 0; i < 120; i++) {
                cam.update(1 / 60, aspect, focus, bounds);
                worst = Math.max(worst, Math.abs(cam.y - y0), Math.abs(visible(cam) - h0));
              }
            expect(worst, tag).toBeLessThanOrEqual(1);
            // Four tiles back from the rim, the drop is let go.
            const away = place(x - side * 4, -side);
            if (away.drop !== null) continue;
            const flat = new Camera();
            flat.snap(away.x, away.y);
            for (let i = 0; i < 240; i++) {
              cam.update(1 / 60, aspect, away, bounds);
              flat.update(1 / 60, aspect, away, bounds);
            }
            expect(cam.y, `${tag}: let go`).toBeCloseTo(flat.y, 2);
          }
        }
    }
    return rims;
  }

  it('turning round at a rim does not swing the view more than a tile', () => {
    expect(turnAtRims(PC, 0)).toBeGreaterThanOrEqual(40);
  });

  it('turning round at a rim does not swing the view more than a tile, on an upright phone with pads (QA-8, AV-21)', () => {
    // RV-11: the drop kept in view also keeps the pads' allowance below the floor.
    expect(turnAtRims(UPRIGHT, 1.1)).toBeGreaterThanOrEqual(40);
  });
});

describe('a ceiling panel about to fall is in view (JN-8)', () => {
  const PC = 16 / 9;
  const UPRIGHT = 412 / 915;

  it('frames every slab and shelf of binders over the hero while it shakes, on PC and upright', () => {
    let spots = 0;
    for (const L of LEVELS) {
      const s = sim(L);
      const bounds = { w: s.w, h: s.h, sky: L.theme === 'rooftop' ? 4 : 0 };
      for (const t of s.things.filter((k) => k.kind === 'panel')) {
        /** Floor height under column x, the panel's own row down, or null. @param {number} x */
        const floor = (x) => {
          let r = Math.floor(t.y) - 1;
          while (r >= 0 && !solid(s, Math.floor(x), r)) r--;
          return r < 0 ? null : r + 1;
        };
        const under = floor(t.x + 0.5);
        // Right under it, and on a higher floor beside it within its reach (1.3 tiles).
        const xs = [t.x + 0.5, t.x - 0.7, t.x + 1.7].filter((x, i) => {
          const y = floor(x);
          return y !== null && y + HERO.h < t.y && (i === 0 || (under !== null && y > under));
        });
        for (const x of xs)
          for (const facing of [-1, 1])
            for (const [aspect, lift] of [
              [PC, 0],
              [UPRIGHT, 1.1],
            ]) {
              const y = /** @type {number} */ (floor(x));
              Object.assign(s.hero, {
                x: x - HERO.w / 2,
                y,
                vx: 0,
                vy: 0,
                facing,
                state: 'ground',
              });
              spots++;
              const tag = `${L.id} panel ${t.x},${t.y} hero ${x},${y} ${facing} ${aspect.toFixed(2)}`;
              const focus = { x, y: y - lift, facing, drop: dropAhead(s) };
              // Settled on the hero, then the panel shakes (0.35 s) as it comes in reach.
              const { cam } = settle(aspect, focus, bounds);
              const shaking = { ...focus, ceiling: ceilingThreat(s) };
              expect(shaking.ceiling, tag).not.toBeNull();
              let out = cam.update(1 / 60, aspect, shaking, bounds);
              for (let i = 0; i < 20; i++) out = cam.update(1 / 60, aspect, shaking, bounds);
              const m = out.viewProj;
              expect(ndcY(m, t.x + 0.5, t.y + 0.5), `${tag}: panel`).toBeLessThan(1);
              expect(Math.abs(ndcX(m, t.x + 0.5, t.y + 0.5)), `${tag}: panel`).toBeLessThan(1);
              expect(ndcY(m, x, y), `${tag}: feet`).toBeGreaterThan(-1);
              expect(ndcY(m, x, y + HERO.h), `${tag}: head`).toBeLessThan(0.95);
            }
      }
    }
    expect(spots).toBeGreaterThanOrEqual(80);
  });

  it('finds the panel over the hero only, and lets the view down once it is gone', () => {
    const s = sim(
      room(12, [
        ['S', 2, 3],
        ['F', 5, 9],
      ]),
    );
    const t = /** @type {any} */ (s.things.find((k) => k.kind === 'panel'));
    s.hero.x = 5.5 - HERO.w / 2;
    expect(ceilingThreat(s)).toEqual({ x: t.x + 0.5, y: t.y + 0.5 });
    s.hero.x = 8;
    expect(ceilingThreat(s)).toBeNull();
    s.hero.x = 5.5 - HERO.w / 2;
    t.state = 'broken';
    expect(ceilingThreat(s)).toBeNull();
  });

  it('ceilingThreat hands out the same object every frame', () => {
    // RV-14: called every frame by main.js, it allocates nothing, and still picks the
    // highest panel of two in reach.
    const s = sim(
      room(12, [
        ['S', 2, 3],
        ['F', 5, 8],
        ['F', 6, 9],
      ]),
    );
    s.hero.x = 5.9 - HERO.w / 2;
    const a = ceilingThreat(s);
    const b = ceilingThreat(s);
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(b).toEqual({ x: 6.5, y: 9.5 });
  });
});

describe('a panel overhead and the cables under a loose slab, both in view (GP-11)', () => {
  const PC = 16 / 9;
  const UPRIGHT = 412 / 915;

  it('finds what loose slabs at hand cover: cables, the void, a deep floor; nothing else', () => {
    // Slabs at columns 6–8 (y 2) over cables (y 1); at 14–15 over a 1-tile hollow.
    const def = room(24, [
      ['S', 2, 3],
      ...fill('-', 6, 8, 2, 2),
      ...fill('^', 6, 8, 1, 1),
      ...fill('-', 14, 15, 2, 2),
      ...fill(' ', 14, 15, 1, 1),
    ]);
    const s = sim(def);
    Object.assign(s.hero, { x: 2.7, y: 3, facing: 1, state: 'ground' });
    expect(slabDrop(s), 'far from the slabs').toBe(null);
    Object.assign(s.hero, { x: 4.6 });
    expect(slabDrop(s), 'walking towards them').toBe(1.5);
    Object.assign(s.hero, { facing: -1 });
    expect(slabDrop(s), 'back to them').toBe(null);
    Object.assign(s.hero, { x: 7.2 });
    expect(slabDrop(s), 'on them').toBe(1.5);
    expect(dropAhead(s), 'the camera’s drop').toBe(1.5);
    Object.assign(s.hero, { y: 4.2, state: 'air' });
    expect(slabDrop(s), 'hopping on them').toBe(1.5);
    Object.assign(s.hero, { y: 3, state: 'hang' });
    expect(slabDrop(s), 'hanging').toBe(null);
    Object.assign(s.hero, { state: 'ground' });
    Object.assign(s.hero, { x: 14.2, state: 'ground' });
    expect(slabDrop(s), 'over a shallow hollow').toBe(null);
    const open = sim(
      room(24, [['S', 2, 3], ...fill('-', 6, 8, 2, 2), ...fill(' ', 6, 8, 0, 1)], { open: true }),
    );
    Object.assign(open.hero, { x: 7.2, y: 3, facing: 1, state: 'ground' });
    expect(slabDrop(open), 'the void').toBe(-1);
  });

  /**
   * The hero on every loose slab with live cables (or the void) under it and a ceiling
   * panel over it, on every stage: settled, then the panel shakes (as JN-8's test).
   * @param {number} aspect @param {number} lift
   */
  function slabSpots(aspect, lift) {
    /** @type {{tag: string, panel: number, cables: number, feet: number, pads: number, visH: number}[]} */
    const out = [];
    for (const L of LEVELS) {
      const s = sim(L);
      const bounds = { w: s.w, h: s.h, sky: L.theme === 'rooftop' ? 4 : 0 };
      for (let c = 1; c < s.w - 1; c++)
        for (let r = 1; r < s.h - 1; r++) {
          if (tileAt(s, c, r) !== TILE.LOOSE || tileAt(s, c, r + 1) !== TILE.EMPTY) continue;
          for (const facing of [-1, 1]) {
            Object.assign(s.hero, {
              x: c + 0.5 - HERO.w / 2,
              y: r + 1,
              vx: 0,
              vy: 0,
              facing,
              state: 'ground',
            });
            const under = slabDrop(s);
            const panel = ceilingThreat(s);
            if (under === null || panel === null) continue;
            const focus = { x: c + 0.5, y: r + 1 - lift, facing, drop: dropAhead(s), pads: lift };
            const { cam } = settle(aspect, focus, bounds);
            const shaking = { ...focus, ceiling: { ...panel } };
            let m = cam.update(1 / 60, aspect, shaking, bounds).viewProj;
            for (let i = 0; i < 40; i++) m = cam.update(1 / 60, aspect, shaking, bounds).viewProj;
            const visH = visible(cam);
            out.push({
              tag: `${L.id} slab ${c},${r} ${facing}`,
              panel: ndcY(m, panel.x, panel.y),
              cables: ndcY(m, c + 0.5, under),
              feet: ndcY(m, c + 0.5, r + 1),
              pads: (2 * lift) / visH,
              visH,
            });
          }
        }
    }
    return out;
  }

  it('frames the cables under a cracking slab while a ceiling panel shakes above (GP-11, Régie son, PC)', () => {
    // Séminaire, Régie son (?stage=7&room=7): slabs x 151–154 (y 2) over cables (y 1),
    // a panel at x 152, y 10. The panel was framed, the cables under the bottom edge.
    const spots = slabSpots(PC, 0);
    const regie = spots.filter((p) => p.tag.startsWith('seminaire slab 15'));
    expect(regie.length).toBeGreaterThanOrEqual(6);
    expect(spots.length).toBeGreaterThanOrEqual(16);
    for (const p of spots) {
      expect(p.panel, `${p.tag}: panel`).toBeLessThan(1);
      expect(p.cables, `${p.tag}: cables`).toBeGreaterThan(-0.95);
      expect(p.feet, `${p.tag}: feet`).toBeGreaterThan(-1);
      // Pulled back no further than a rim does (DROP_ZOOM).
      expect(p.visH, p.tag).toBeLessThanOrEqual(8.2 * 1.25 + 1e-6);
    }
  });

  it('frames both on an upright phone too, the cables above the pads, without zooming (RA-8)', () => {
    const base = followHeight(UPRIGHT, 12);
    const spots = slabSpots(UPRIGHT, 1.1);
    expect(spots.length).toBeGreaterThanOrEqual(16);
    for (const p of spots) {
      expect(p.panel, `${p.tag}: panel`).toBeLessThan(1);
      expect(p.cables, `${p.tag}: cables`).toBeGreaterThan(-1 + p.pads);
      expect(p.feet, `${p.tag}: feet`).toBeGreaterThan(-1);
      expect(p.visH, p.tag).toBeLessThanOrEqual(base * 1.25 + 1e-6);
    }
  });
});

describe('an upright phone pulls back during a long jump (IN-39)', () => {
  const UPRIGHT = 412 / 915;
  const PC = 16 / 9;
  /**
   * A hero in the air at x 20 (feet y 5) facing right, the landing `ahead` tiles further;
   * the camera settled on the floor first, then `frames` of flight with `land` or not.
   * @param {number} aspect @param {number} ahead @param {boolean} told @param {number} frames
   */
  function flight(aspect, ahead, told, frames) {
    const bounds = { w: 100, h: 20 };
    const focus = { x: 20, y: 5, facing: 1, drop: null, ceiling: null, pads: 0, land: null };
    const { cam } = settle(aspect, focus, bounds);
    const base = visible(cam);
    const land = { cost: 'safe', x: 20 + ahead, y: 5 };
    const flying = { ...focus, land: told ? land : null };
    let m = cam.update(1 / 60, aspect, flying, bounds).viewProj;
    let most = base;
    for (let i = 1; i < frames; i++) {
      m = cam.update(1 / 60, aspect, flying, bounds).viewProj;
      most = Math.max(most, visible(cam));
    }
    const x = ndcX(m, land.x, land.y);
    // Back on the floor: the usual framing again.
    for (let i = 0; i < 90; i++) cam.update(1 / 60, aspect, focus, bounds);
    return { x, base, most, after: visible(cam) };
  }

  it('brings a landing just out of the frame into view, by 15 % at most, and comes back', () => {
    const off = flight(UPRIGHT, 3.8, false, 15);
    const on = flight(UPRIGHT, 3.8, true, 15);
    expect(off.x).toBeGreaterThan(1);
    expect(on.x).toBeLessThan(1);
    expect(on.most).toBeGreaterThan(on.base * 1.02);
    expect(on.most).toBeLessThanOrEqual(on.base * 1.15 + 1e-6);
    expect(on.after).toBeCloseTo(on.base, 2);
    // A landing far out pulls back 15 % and no more.
    expect(flight(UPRIGHT, 12, true, 60).most).toBeLessThanOrEqual(on.base * 1.15 + 1e-6);
    // A landing already in view, or a wide screen: nothing moves.
    const near = flight(UPRIGHT, 1, true, 30);
    expect(near.most).toBeCloseTo(near.base, 4);
    const pc = flight(PC, 9, true, 30);
    expect(pc.most).toBeCloseTo(pc.base, 4);
  });
});

describe('an upright phone leads a runner further (GP-5)', () => {
  const UPRIGHT = 412 / 915;
  const visW = followHeight(UPRIGHT, 12) * UPRIGHT;

  it('leads further with speed, back to the usual lead at a stop', () => {
    const still = portraitLead(visW, 1, 0);
    // The usual lead, short of leaving the hero's back within 15 % of the edge (AV-22).
    expect(still).toBeCloseTo(Math.min(1.5, visW * 0.3, visW * 0.345 - HERO.w / 2), 2);
    // Kévin at full run: the camera's lag made up on top.
    expect(portraitLead(visW, 1, 6.2)).toBeGreaterThan(still + 1);
    expect(portraitLead(visW, -1, -7)).toBeLessThan(-still - 1);
  });

  it('shows 3.5 tiles ahead of a runner, the hero’s back 15 % in from the edge (AV-22)', () => {
    for (const hero of /** @type {const} */ (['kevin', 'charline'])) {
      const s = sim(room(80, [['S', 3, 3]]), hero);
      const cam = new Camera();
      cam.snap(s.hero.x, s.hero.y + 3);
      let m = cam.out.viewProj;
      let worst = 0;
      let back = 1;
      for (let f = 0; f < 300; f++) {
        step(s, input({ right: true }));
        const h = s.hero;
        const x = h.x + HERO.w / 2;
        m = cam.update(
          1 / 60,
          UPRIGHT,
          { x, y: h.y - 1.1, facing: h.facing },
          { w: 80, h: 12 },
        ).viewProj;
        worst = Math.max(worst, Math.abs(ndcX(m, x, h.y + 0.8)));
        if (f === 150)
          expect(ndcX(m, x + 3.5, h.y), `${hero}: three tiles and a half ahead`).toBeLessThan(1.05);
        // The hero's back never nears the edge of the screen (AV-22): 15 % of the width.
        if (f > 0) back = Math.min(back, ndcX(m, x - HERO.w / 2, h.y + 0.8));
      }
      expect(worst, `${hero}: the hero stays inside`).toBeLessThan(0.85);
      expect((back + 1) / 2, `${hero}: the hero's back (AV-22)`).toBeGreaterThanOrEqual(0.15);
    }
  });
});

describe('an upright phone keeps a drop just left behind in view (GP-5 4)', () => {
  const UPRIGHT = 412 / 915;
  const bounds = { w: 100, h: 12 };
  /**
   * The hero flies over a drop (shown from x 40 on, facing right), lands at x 41.2 and
   * walks on to `stop`, then stands there; where the pit's spot a tile behind the last
   * spot of the drop (x 39) is on the screen at the end.
   * @param {number} aspect @param {number} stop @param {boolean} [jumped]
   * @param {number} [rest] Frames standing at `stop`.
   */
  function landPast(aspect, stop, jumped = true, rest = 120) {
    const cam = new Camera();
    cam.snap(38, 3);
    const focus = {
      x: 38,
      y: 3 - 1.1,
      facing: 1,
      drop: /** @type {number | null} */ (null),
      pads: 1.1,
    };
    for (let i = 0; i < 120; i++) cam.update(1 / 60, aspect, focus, bounds);
    let m = cam.out.viewProj;
    for (let x = 38; x < stop; x += 0.1) {
      focus.x = x;
      // Over the pit (x 38 to 40), the drop under the hero shows.
      focus.drop = jumped && x <= 40 ? 1 : null;
      m = cam.update(1 / 60, aspect, focus, bounds).viewProj;
    }
    for (let i = 0; i < rest; i++) m = cam.update(1 / 60, aspect, focus, bounds).viewProj;
    return ndcX(m, 39, 2);
  }

  it('shows the pit behind a hero who stopped just past it, as long as they stay near', () => {
    // Stopped 1.8 tiles past the pit's last spot: a tile of the pit stays in, the hero
    // centred a little behind (the usual lead would leave it out).
    expect(landPast(UPRIGHT, 41.8)).toBeGreaterThan(-1);
    expect(landPast(UPRIGHT, 41.8, false)).toBeLessThan(-1);
    // Running on, away from it: the usual lead (the view leads the runner).
    expect(landPast(UPRIGHT, 42.4, true, 0)).toBeLessThan(-1);
    // Walked on past REAR_KEEP: the usual lead again.
    expect(landPast(UPRIGHT, 43)).toBeCloseTo(landPast(UPRIGHT, 43, false), 2);
    // A wide screen frames as before.
    expect(landPast(16 / 9, 41.8)).toBeCloseTo(landPast(16 / 9, 41.8, false), 2);
  });
});

describe('jumps of the solver’s route (A2, GP-5)', () => {
  // Every stage: every jump of the solver's winning route, the camera followed step by
  // step as main.js feeds it; at take-off, is the landing in the frame? Plans come from a
  // disk cache shared with scripts/kit.js (same file names and key: level, hero, budget
  // and every file of src/game), solved once per change of the simulation.
  const KEYS = /** @type {const} */ (['left', 'right', 'up', 'down', 'jump', 'fire']);
  /** The 64 possible inputs, shared (a plan is a list of [input bits, frames] runs). */
  const INPUTS = Array.from(
    { length: 64 },
    (_, bits) =>
      /** @type {import('../src/game/sim.js').Input} */ (
        Object.fromEntries(KEYS.map((k, i) => [k, Boolean(bits & (1 << i))]))
      ),
  );
  /**
   * The routes the camera is judged on (tests/camera-routes.json, "bits*frames" runs): the
   * solver's winning plans at the commit of the test, kept so this test never searches
   * (minutes and half a gigabyte on the roof). A route that no longer wins (the simulation
   * changed) is solved again, through the kit's disk cache, with a warning: refresh the
   * file with `NAO_ROUTES=1 npx vitest run tests/camera.test.js -t "jumps of the solver"`.
   */
  const ROUTES = /** @type {Record<string, string>} */ (
    JSON.parse(readFileSync(new URL('./camera-routes.json', import.meta.url), 'utf8'))
  );
  /** @param {string} route @returns {Array<[number, number]>} */
  const runsOf = (route) =>
    route.split(' ').map((r) => /** @type {[number, number]} */ (r.split('*').map(Number)));
  /**
   * The solver's plan as [input bits, frames] runs, from the kit's disk cache when the
   * same level, hero, budget and simulation were solved before, else solved and kept there.
   * @param {number} index @param {'kevin'|'charline'} hero
   * @returns {Array<[number, number]>}
   */
  function solved(index, hero) {
    const level = LEVELS[index];
    const nodes = level.boss ? 500000 : 200000;
    const game = new URL('../src/game/', import.meta.url);
    const hash = createHash('sha1').update(JSON.stringify([level, hero, undefined, nodes]));
    for (const f of readdirSync(game).sort()) hash.update(f).update(readFileSync(new URL(f, game)));
    const dir = join(tmpdir(), 'naorush-plans');
    const file = join(dir, `${level.id}-${hero}-${hash.digest('hex').slice(0, 16)}.json`);
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      // Not solved yet: solve it, and keep it.
    }
    const plan = solve(createSim(level, hero), { maxNodes: nodes });
    expect(plan.won, `${level.id} ${hero}: solved`).toBe(true);
    /** @type {Array<[number, number]>} */
    const runs = [];
    for (const i of plan.inputs) {
      const bits = KEYS.reduce((b, k, j) => b | (i[k] ? 1 << j : 0), 0);
      const last = runs[runs.length - 1];
      if (last && last[0] === bits) last[1]++;
      else runs.push([bits, 1]);
    }
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify(runs));
    return runs;
  }
  /** Routes solved again this run (NAO_ROUTES=1 writes them all back). */
  const fresh = new Map();
  afterAll(() => {
    if (!process.env.NAO_ROUTES) return;
    const all = { ...ROUTES };
    for (const [key, runs] of fresh)
      all[key] = runs.map((/** @type {number[]} */ r) => r.join('*')).join(' ');
    const lines = Object.entries(all).map(
      ([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`,
    );
    writeFileSync(new URL('./camera-routes.json', import.meta.url), `{\n${lines.join(',\n')}\n}\n`);
  });
  /** A jump this many steps after leaving a floor still leaves from its rim (sim.js COYOTE, 0.1 s). */
  const COYOTE_STEPS = 7;
  /** IN-39: a landing in view this many steps (0.25 s) before touchdown was seen in time. */
  const LAND_SEEN = 15;
  /** Upright phones follow 1.1 tiles lower (main.js touchLift). */
  const DEVICES = /** @type {const} */ ([
    ['pc', 1280 / 720, 0],
    ['portrait', 412 / 915, 1.1],
  ]);
  /**
   * Where every jump of the route lands, in the frame at take-off (NDC), on PC and on an
   * upright phone: one run of the plan, a camera per screen. Nothing is kept but these.
   * @param {number} index @param {'kevin'|'charline'} hero
   * @param {Array<[number, number]>} runs The route, as [input bits, frames] runs.
   */
  function jumps(index, hero, runs) {
    const level = LEVELS[index];
    const s = createSim(level, hero);
    const bounds = { w: s.w, h: s.h, sky: level.theme === 'rooftop' ? 4 : 0 };
    const views = DEVICES.map(([, aspect, lift]) => {
      const cam = new Camera();
      cam.snap(s.hero.x, s.hero.y + 3);
      /** @type {{x: number, y: number, facing: number, peek: number, drop: number | null, ceiling: {x: number, y: number} | null, pads: number, land: {cost: string, x: number, y: number} | null}} */
      const follow = {
        x: 0,
        y: 0,
        facing: 0,
        peek: 0,
        drop: null,
        ceiling: null,
        pads: lift,
        land: null,
      };
      return {
        aspect,
        lift,
        cam,
        follow,
        m: new Float32Array(16),
        /** @type {Array<[number, number]>} */
        out: [],
        /** IN-39: the frames of the flight under way (one matrix each, reused). */
        ring: Array.from({ length: 300 }, () => new Float32Array(16)),
        flown: 0,
        /** Per jump: the landing in view LAND_SEEN steps before touchdown (or from take-off). */
        /** @type {boolean[]} */
        seen: [],
        /** Steps at rest with the view pulled back (IN-39: never). */
        restPull: 0,
      };
    });
    let f = -1;
    let open = -1;
    let floorY = NaN;
    let floorF = -Infinity;
    /** GP-5: the game at every take-off, both cameras with it. */
    /** @type {Snap[]} */
    const snaps = [];
    for (const [bits, n] of runs)
      for (let k = 0; k < n; k++) {
        f++;
        // Where the feet last stood before the take-off (a rim's floor; coyote time too).
        if (s.hero.state === 'ground') {
          floorY = s.hero.y;
          floorF = f;
        }
        step(s, INPUTS[bits]);
        const h = s.hero;
        const jumped = s.events.some((e) => e.type === 'jump');
        const landed = open >= 0 && (h.state === 'ground' || h.state === 'hang') && f > open + 3;
        const drop = dropAhead(s);
        const ceiling = ceilingThreat(s);
        // As main.js: the landing of the flight under way (IN-39), none on the floor.
        const land = h.state === 'air' ? landingProbe(s) : null;
        for (const v of views) {
          // As main.js: the fight framing in a boss arena, else the follow camera's focus.
          const fight = fightFocus(s, v.lift, v.aspect);
          const focus = fight ?? v.follow;
          if (!fight) {
            v.follow.x = h.x + HERO.w / 2;
            v.follow.y = h.y - v.lift;
            v.follow.facing = h.facing;
            v.follow.peek = h.peek ?? 0;
            v.follow.drop = drop;
            v.follow.ceiling = ceiling;
            v.follow.land = land;
          }
          const { viewProj } = v.cam.update(1 / 60, v.aspect, focus, bounds);
          if (!fight && h.state === 'ground' && Math.abs(h.vx) < 0.05 && v.cam.pull > 1)
            v.restPull++;
          if (jumped) {
            v.m.set(viewProj);
            v.flown = 0;
          }
          // Where the jump lands: the feet, or the ledge a hanging hero holds (the feet
          // dangle under it, below the map on the roof's pillars).
          const ly = h.state === 'hang' && h.ledge ? h.ledge.y : h.y + 0.2;
          if (open >= 0 || jumped) {
            if (landed) {
              const x = h.x + HERO.w / 2;
              const n = Math.min(v.flown, v.ring.length);
              let first = -1;
              for (let i = 0; i < n && first < 0; i++) {
                const nx = ndcX(v.ring[i], x, ly),
                  ny = ndcY(v.ring[i], x, ly);
                if (Math.abs(nx) <= 1.05 && Math.abs(ny) <= 1.05) first = i;
              }
              v.seen.push(first >= 0 && first <= Math.max(0, n - LAND_SEEN));
            } else if (v.flown < v.ring.length) v.ring[v.flown++].set(viewProj);
          }
          if (landed) {
            const x = h.x + HERO.w / 2;
            v.out.push([ndcX(v.m, x, ly), ndcY(v.m, x, ly)]);
          }
        }
        if (jumped) {
          open = f;
          snaps.push({
            f,
            s: structuredClone(s),
            cams: views.map((v) => cloneCam(v.cam)),
            ms: views.map((v) => v.m.slice()),
            floor: f - floorF <= COYOTE_STEPS ? floorY : NaN,
          });
        } else if (landed) open = -1;
      }
    return {
      won: s.won,
      pc: views[0].out,
      portrait: views[1].out,
      seen: views[1].seen,
      restPull: views[1].restPull,
      /** @type {Snap[] | null} */
      snaps,
      flat: runs.flatMap(([bits, n]) => Array.from({ length: n }, () => INPUTS[bits])),
    };
  }
  /**
   * A hero's jumps on a stage: along the kept route, or the solver's when that one no
   * longer wins (or NAO_ROUTES=1).
   * @param {number} index @param {'kevin'|'charline'} hero
   */
  function heroJumps(index, hero) {
    const key = `${LEVELS[index].id} ${hero}`;
    if (!process.env.NAO_ROUTES && ROUTES[key]) {
      const kept = jumps(index, hero, runsOf(ROUTES[key]));
      if (kept.won) return kept;
      console.warn(`${key}: the kept route no longer wins; refresh tests/camera-routes.json`);
    }
    const runs = solved(index, hero);
    fresh.set(key, runs);
    const again = jumps(index, hero, runs);
    expect(again.won, `${key}: the solver's route wins`).toBe(true);
    return again;
  }
  /** @type {Map<number, Record<'kevin'|'charline', ReturnType<typeof jumps>>>} */
  const done = new Map();
  /** Both heroes' jumps for a stage, computed once for its three tests. @param {number} index */
  function stageJumps(index) {
    let r = done.get(index);
    if (!r) {
      r = { kevin: heroJumps(index, 'kevin'), charline: heroJumps(index, 'charline') };
      done.set(index, r);
    }
    return r;
  }
  const blind = (/** @type {Array<[number, number]>} */ js, edge = 1.05) =>
    js.filter(([x, y]) => Math.abs(x) > edge || Math.abs(y) > edge).length;

  // ---- GP-5, « saut à l'aveugle » (prompt/LISTES.md, Caméra, 2026-12-05) -------------
  // A blind jump: its landing is out of the frame at take-off AND what it costs (a heart,
  // a return to the badge) is neither told by the scenery before the take-off nor seen in
  // time to be avoided in the air. No overlay counts: only the fixed scenery (the hazard
  // tape of IN-38, src/app/draw-edges.js) and the camera. Judged on the costly jumps out of
  // the frame of the kept routes: from every take-off of a route, the same jump played on
  // with other keys in the air (the route's keys for 0 to 36 steps, then a direction, or
  // none, with jump held or let go: a jump let go at mid-course, a turn back), every flight
  // that ends on a heart or a death with its landing out of the frame at take-off is held to
  // (2) on an upright phone, the landing in the frame at least 0.25 s before the contact
  //     (the void: where the fall leaves the bottom of the map);
  // (3) on an upright phone and on a PC, a death either left from a rim whose tape was in the
  //     frame at take-off, or can still be avoided by a control in the air from the step its
  //     danger comes into the frame.
  // (1) is tests/edges.test.js (a tape on every deadly rim), (4) tests/deathmap.test.js,
  // (5) the PC and IN-39 tests below. The flight ends at the first contact: a floor, a lift,
  // a ledge, live cables, the void, or anyone's blow or push (a colleague's bump, a hit:
  // not a landing, not judged).
  /**
   * The game at a take-off, each screen's camera with it (DEVICES order) and its frame;
   * `floor`: the feet's height just before, on the ground (NaN: off a lift's deck counts
   * too, in the air: a double jump).
   * @typedef {{f: number, s: import('../src/game/sim.js').Sim, cams: Camera[], ms: Float32Array[], floor: number}} Snap
   */
  /** A camera with all its state (the follow camera smooths over its own past). @param {Camera} c */
  function cloneCam(c) {
    return /** @type {Camera} */ (
      Object.assign(Object.create(Camera.prototype), structuredClone({ ...c }))
    );
  }
  /** Steps after the take-off the keys may change at. */
  const SWITCH_AT = [0, 6, 12, 18, 24, 36];
  /** Longest flight followed (4 s). */
  const FLIGHT_MAX = 240;
  /** Each screen's frames of the flight under way (reused). */
  const frames = DEVICES.map(() => Array.from({ length: FLIGHT_MAX }, () => new Float32Array(16)));
  /**
   * How a flight ends on this step, or null while it goes on.
   * @param {import('../src/game/sim.js').Sim} s
   * @returns {'safe' | 'heart' | 'death' | 'blow' | null}
   */
  function contact(s) {
    // A death comes with its zap: looked for first.
    if (s.events.some((e) => e.type === 'death')) return 'death';
    if (s.events.some((e) => e.type === 'hardland')) return 'heart';
    if (s.events.some((e) => e.type === 'hurt' || e.type === 'bump')) return 'blow';
    const st = s.hero.state;
    return st === 'ground' || st === 'hang' || st === 'climb' ? 'safe' : null;
  }
  /** @param {boolean} left @param {boolean} right @param {boolean} jump */
  const keys = (left, right, jump) => input({ left, right, jump });
  /**
   * One step of the game as main.js runs it, the simulation then each screen's follow
   * camera (the landing of the flight under way, IN-39).
   * @param {import('../src/game/sim.js').Sim} s @param {import('../src/game/sim.js').Input} inp
   * @param {Camera[]} cams @param {{w: number, h: number, sky: number}} bounds
   * @param {number} j Index of the step in the flight (frames[d][j] receive the view-projections).
   */
  function gameStep(s, inp, cams, bounds, j) {
    step(s, inp);
    const h = s.hero;
    const drop = dropAhead(s);
    const ceiling = ceilingThreat(s);
    const land = h.state === 'air' ? landingProbe(s) : null;
    for (let d = 0; d < DEVICES.length; d++) {
      const [, aspect, lift] = DEVICES[d];
      const focus = fightFocus(s, lift, aspect) ?? {
        x: h.x + HERO.w / 2,
        y: h.y - lift,
        facing: h.facing,
        peek: h.peek ?? 0,
        drop,
        ceiling,
        pads: lift,
        land,
      };
      frames[d][j].set(cams[d].update(1 / 60, aspect, focus, bounds).viewProj);
    }
  }
  /**
   * A route's jump played on with other keys: `keysAt(j)` for the j-th step after the
   * take-off. Fills `frames`.
   * @param {Snap} snap @param {(j: number) => import('../src/game/sim.js').Input} keysAt
   * @param {{w: number, h: number, sky: number}} bounds
   */
  function fly(snap, keysAt, bounds) {
    const s = structuredClone(snap.s);
    const cams = snap.cams.map(cloneCam);
    /** @type {{x: number, y: number} | null} */
    let rim = null;
    for (let j = 1; j <= FLIGHT_MAX; j++) {
      gameStep(s, keysAt(j), cams, bounds, j - 1);
      const h = s.hero;
      // Into the void: where the fall leaves the bottom of the map.
      if (!rim && h.y < 0) rim = { x: h.x + HERO.w / 2, y: 0 };
      const end = contact(s);
      if (!end) continue;
      const cause = s.events.find((e) => e.type === 'death')?.cause ?? '';
      const fell = cause === 'void' || cause === 'trapdoor';
      const at = fell
        ? (rim ?? { x: h.x + HERO.w / 2, y: 0 })
        : { x: h.x + HERO.w / 2, y: h.y + 0.2 };
      return { end, n: j, at, cause };
    }
    return null;
  }
  /** @param {Float32Array} m @param {{x: number, y: number}} p */
  const inFrame = (m, p) => Math.abs(ndcX(m, p.x, p.y)) <= 1 && Math.abs(ndcY(m, p.x, p.y)) <= 1;
  /**
   * GP-5 (3): a deadly rim taped in the frame at take-off (IN-38, traps.js lethalEdges, as
   * draw-edges.js tapes them; its tape: the rim's corner, a little above the floor): the
   * rim the hero took off from (of the floor the feet last stood on, on the way the flight
   * went, at most a tile behind: a jump in coyote time), or a rim of the pit the flight
   * ends in (every column from the rim to the death falls into the same cables or void).
   * @param {ReadonlyArray<import('../src/game/traps.js').Edge>} edges @param {Snap} snap
   * @param {Float32Array} m @param {number} way +1 right, -1 left.
   * @param {{x: number, cause: string}} end Where the flight ended, and why.
   */
  function tapedRim(edges, snap, m, way, end) {
    const s = snap.s;
    const mid = s.hero.x + HERO.w / 2;
    const cause = end.cause === 'void' || end.cause === 'cables' ? end.cause : '';
    /** @param {import('../src/game/traps.js').Edge} e */
    const pit = (e) => {
      const c1 = Math.floor(end.x);
      if (!cause || (c1 + 0.5 - e.x) * e.side < 0) return false;
      for (let c = e.side > 0 ? e.x : e.x - 1; c !== c1 + e.side; c += e.side)
        if (fallEnd(s, c, e.y) !== cause) return false;
      return true;
    };
    return edges.some(
      (e) =>
        ((e.side === way && Math.abs(e.y - snap.floor) < 0.3 && (e.x - mid) * way > -1) ||
          pit(e)) &&
        inFrame(m, { x: e.x, y: e.y + 0.15 }),
    );
  }
  /**
   * Where a fall into the void shows as a danger: the mouth of the pit at the death
   * column, as high as the lower of its two sides' floors (the void has no bottom to see).
   * @param {import('../src/game/sim.js').Sim} s @param {number} x @param {number} top Rows above it are not looked at.
   */
  function mouth(s, x, top) {
    const c0 = Math.floor(x);
    let y = top;
    for (const side of [-1, 1])
      for (let c = c0; c >= 0 && c < s.w; c += side) {
        let r = Math.floor(top);
        while (r >= 0 && !solid(s, c, r)) r--;
        if (r >= 0) {
          y = Math.min(y, r + 1);
          break;
        }
      }
    return { x, y };
  }
  /**
   * The costly route jumps out of the frame of a hero on a stage, per screen, and how
   * conditions (2) (upright) and (3) (both) fare (a line per failure).
   * @param {number} index @param {ReturnType<typeof jumps>} js
   */
  function costly(index, js) {
    const level = LEVELS[index];
    const tally = () => ({
      costly: 0,
      hearts: 0,
      deaths: 0,
      taped: 0,
      late: /** @type {string[]} */ ([]),
      doomed: /** @type {string[]} */ ([]),
    });
    const r = { pc: tally(), portrait: tally() };
    if (!js.snaps) throw new Error('take-offs already judged');
    const edges = js.snaps.length ? lethalEdges(js.snaps[0].s) : [];
    for (const snap of js.snaps) {
      const s0 = snap.s;
      const bounds = { w: s0.w, h: s0.h, sky: level.theme === 'rooftop' ? 4 : 0 };
      /** The route's keys j steps after the take-off. @param {number} j */
      const route = (j) => js.flat[snap.f + j] ?? IDLE;
      const ends = DEVICES.map(() => new Set());
      for (const k of SWITCH_AT)
        for (const dir of [-1, 0, 1])
          for (const jump of [true, false]) {
            const held = keys(dir < 0, dir > 0, jump);
            const keysAt = (/** @type {number} */ j) => (j <= k ? route(j) : held);
            const end = fly(snap, keysAt, bounds);
            if (!end || (end.end !== 'heart' && end.end !== 'death')) continue;
            // The same flight reached by other keys is judged once.
            const sig = `${end.end} ${end.n} ${end.at.x.toFixed(2)}`;
            const n = end.n;
            const x0 = s0.hero.x + HERO.w / 2;
            const way = Math.sign(end.at.x - x0) || s0.hero.facing;
            for (let d = 0; d < DEVICES.length; d++) {
              const [name] = DEVICES[d];
              if (ends[d].has(sig) || inFrame(snap.ms[d], end.at)) continue;
              ends[d].add(sig);
              const t = r[name];
              t.costly++;
              if (end.end === 'heart') t.hearts++;
              else t.deaths++;
              const tag = `${level.id} ${s0.heroId} ${name} step ${snap.f} (${x0.toFixed(1)}, ${s0.hero.y.toFixed(1)}), keys changed after ${k}: ${dir} ${jump ? 'jump' : '-'} → ${end.end} ${end.cause} at (${end.at.x.toFixed(1)}, ${end.at.y.toFixed(1)}) after ${n}`;
              let seen = -1;
              for (let i = 0; i < n && seen < 0; i++)
                if (inFrame(frames[d][i], end.at)) seen = i + 1;
              // (2) The landing in the frame 0.25 s before the contact (upright phones).
              if (name === 'portrait' && (seen < 0 || seen > n - LAND_SEEN))
                t.late.push(`${tag}: landing in frame at ${seen < 0 ? 'never' : seen}`);
              if (end.end !== 'death') continue;
              // The danger: where the hero meets it, or the mouth of a pit into the void.
              const danger = end.cause === 'void' ? mouth(s0, end.at.x, s0.hero.y) : end.at;
              let shown = -1;
              for (let i = 0; i < n && shown < 0; i++)
                if (inFrame(frames[d][i], danger)) shown = i + 1;
              // (3) Told by a taped rim at take-off, or avoidable once the danger shows.
              if (tapedRim(edges, snap, snap.ms[d], way, { x: end.at.x, cause: end.cause }))
                t.taped++;
              else if (shown < 0 || !avoidable(snap, keysAt, route, shown, k))
                t.doomed.push(
                  `${tag}: no tape in view, danger in frame at ${shown < 0 ? 'never' : shown}`,
                );
            }
          }
    }
    return r;
  }
  /**
   * Whether a death can still be avoided from step `from` of its flight (the step its
   * danger came into the frame): the route's own keys, the flight's keys for a while (0 to
   * 20 steps), then any direction (or none) with jump held, let go, or pressed again (a
   * double jump left).
   * @param {Snap} snap @param {(j: number) => import('../src/game/sim.js').Input} keysAt
   * @param {(j: number) => import('../src/game/sim.js').Input} route
   * @param {number} from @param {number} k Steps of the route's keys in the flight.
   */
  function avoidable(snap, keysAt, route, from, k) {
    const at = structuredClone(snap.s);
    for (let j = 1; j <= from; j++) step(at, keysAt(j));
    /** @type {Array<(i: number) => import('../src/game/sim.js').Input>} */
    const tries = [];
    // Still on the route's keys there: the route itself goes on (it wins).
    if (from <= k) tries.push((i) => route(from + 1 + i));
    for (const wait of [0, 3, 6, 10, 15, 20])
      for (const dir of [-1, 0, 1])
        for (const jump of ['hold', 'free', 'press'])
          tries.push((i) =>
            i < wait
              ? keysAt(from + 1 + i)
              : keys(dir < 0, dir > 0, jump === 'hold' || (jump === 'press' && i > wait)),
          );
    for (const keysOf of tries) {
      const s = structuredClone(at);
      for (let i = 0; i < FLIGHT_MAX; i++) {
        step(s, keysOf(i));
        const end = contact(s);
        if (end === 'death') break;
        if (end) return true;
      }
    }
    return false;
  }
  /** @type {Map<number, Record<'kevin'|'charline', ReturnType<typeof costly>>>} */
  const judged = new Map();
  /** Both heroes' costly jumps for a stage, judged once for its tests. @param {number} index */
  function stageCostly(index) {
    let r = judged.get(index);
    if (!r) {
      const js = stageJumps(index);
      r = { kevin: costly(index, js.kevin), charline: costly(index, js.charline) };
      js.kevin.snaps = js.charline.snaps = null;
      judged.set(index, r);
    }
    return r;
  }

  /**
   * GP-5 (3), still open, measured at the commit of the test. None since tour 15: the
   * roof's Héliport gondola (Charline off its foot, falling short of the pillar at x 194)
   * now rises beside a one-tile ledge whose taped rim is in an upright frame at take-off.
   * @type {Record<string, string>}
   */
  const DOOMED = {};

  /**
   * Still open (GP-5), measured at the commit of the test (blind jumps / jumps). PC: a
   * landing beyond 1.15. Upright phone: more than 10 % beyond 1.05; the view is 4.7 tiles
   * wide and the hero's back stays 15 % in from the edge (AV-22), so about 3.7 tiles show
   * ahead of a runner: longer jumps land out of the frame unless the view widens, which
   * RA-8 forbids. Every blind one is out across, none above or below.
   * @type {Record<string, {pc?: string, kevin?: string, charline?: string}>}
   */
  const OPEN = {
    // Tour 15, new Parking (DF-14): Kévin's are 4 tiles from a standstill, 0.02 to 0.3 tile
    // past the upright edge (and a bounce). (PC, GP-13: Charline's van → vacuum → x 63.5
    // chain, 11.6 tiles, is in view since a wide screen leads a runner too.)
    parking: { kevin: '7/57, 12 %', charline: '20/42, 48 %' },
    lcp7: { charline: '23/44, 52 %' },
    ts: { kevin: '23/227, 10.1 %', charline: '26/182, 14 %' },
    copil: { kevin: '12/62, 19 %', charline: '24/47, 51 %' },
    rooftop: { kevin: '22/149, 15 %', charline: '44/192, 23 %' },
    intercontrat: { kevin: '11/61, 18 %', charline: '22/38, 58 %' },
    pause: { charline: '23/49, 47 %' },
    seminaire: { charline: '32/47, 68 %' },
  };

  it('judges over a hundred costly jumps out of the frame, hearts and deaths, upright and PC (GP-5)', () => {
    let hearts = 0,
      deaths = 0,
      pc = 0,
      taped = 0;
    for (let i = 0; i < LEVELS.length; i++)
      for (const r of Object.values(stageCostly(i))) {
        hearts += r.portrait.hearts;
        deaths += r.portrait.deaths;
        pc += r.pc.costly;
        taped += r.portrait.taped + r.pc.taped;
      }
    const all = `${hearts} hearts, ${deaths} deaths upright, ${pc} on a PC, ${taped} off a taped rim`;
    expect(hearts, all).toBeGreaterThan(10);
    expect(deaths, all).toBeGreaterThan(100);
    expect(pc, all).toBeGreaterThan(20);
    expect(taped, all).toBeGreaterThan(20);
  }, 3_600_000);

  LEVELS.forEach((level, index) => {
    const open = OPEN[level.id] ?? {};
    const time = level.theme === 'rooftop' || level.boss ? 1_200_000 : 300_000;
    describe(level.id, () => {
      (open.pc ? it.fails : it)(
        `shows where every jump of the solver’s route lands before take-off${open.pc ? ` (open: ${open.pc})` : ''}`,
        () => {
          for (const hero of /** @type {const} */ (['kevin', 'charline'])) {
            const { pc } = stageJumps(index)[hero];
            expect(pc.length, hero).toBeGreaterThan(30);
            expect(blind(pc, 1.15), `${hero} pc`).toBe(0);
          }
        },
        time,
      );
      it(
        'in portrait, the long-jump pull-back shows ≥ 90 % of the route’s landings, never at rest (IN-39)',
        () => {
          for (const hero of /** @type {const} */ (['kevin', 'charline'])) {
            const { seen, restPull } = stageJumps(index)[hero];
            expect(seen.length, hero).toBeGreaterThan(30);
            const late = seen.filter((x) => !x).length;
            expect(late / seen.length, `${hero}: ${late}/${seen.length}`).toBeLessThanOrEqual(0.1);
            expect(restPull, hero).toBe(0);
          }
        },
        time,
      );
      it(
        'shows the landing of every costly jump out of an upright frame 0.25 s before the contact (GP-5 2)',
        () => {
          for (const hero of /** @type {const} */ (['kevin', 'charline'])) {
            const r = stageCostly(index)[hero].portrait;
            expect(r.late, `${hero}: ${r.costly} costly jumps`).toEqual([]);
          }
        },
        time,
      );
      (DOOMED[level.id] ? it.fails : it)(
        `starts every deadly jump out of the frame from a taped rim in view, or leaves it avoidable once its danger shows, upright and PC (GP-5 3)${DOOMED[level.id] ? ` (open: ${DOOMED[level.id]})` : ''}`,
        () => {
          const doomed = [];
          const counts = [];
          for (const hero of /** @type {const} */ (['kevin', 'charline']))
            for (const name of /** @type {const} */ (['portrait', 'pc'])) {
              const r = stageCostly(index)[hero][name];
              doomed.push(...r.doomed);
              counts.push(`${hero} ${name}: ${r.deaths} deadly jumps, ${r.taped} taped`);
            }
          expect(doomed, counts.join('; ')).toEqual([]);
        },
        time,
      );
      for (const hero of /** @type {const} */ (['kevin', 'charline'])) {
        const was = open[hero];
        (was ? it.fails : it)(
          `shows where ${hero === 'kevin' ? 'Kévin' : 'Charline'}’s jumps land before take-off on an upright phone${was ? ` (open: ${was})` : ''}`,
          () => {
            const js = stageJumps(index)[hero].portrait;
            expect(blind(js) / js.length).toBeLessThanOrEqual(0.1);
          },
          time,
        );
      }
    });
  });
});

describe('the hero stays under the HUD band, clear of the toast and bubbles (JN-18)', () => {
  // Parking, Passerelle (?stage=0&room=4): a walkway at y 8 under the ceiling (y 10),
  // the cables 6 tiles down. Measured in the game (tour 15): the HUD pills end 56 px down,
  // a toast starts 66 px down: one line on a PC (bottom at 112 px of 720); on an upright
  // phone, kept clear up to two lines (132 px of 915; camera.js TOP_BAND_UPRIGHT, RA-8,
  // AV-21), at the rim of a deep pit only under the pills (64 px: its cables stay over the
  // touch pads first, AV-21). A two-line speech bubble is 56 px tall, kept 8 px from the top.
  const PARKING = LEVELS[0];
  const KEYS = /** @type {const} */ (['left', 'right', 'up', 'down', 'jump', 'fire']);
  const ROUTES = /** @type {Record<string, string>} */ (
    JSON.parse(readFileSync(new URL('./camera-routes.json', import.meta.url), 'utf8'))
  );
  const DEVICES = /** @type {const} */ ([
    ['pc', 1280, 720, 0, 112],
    ['portrait', 412, 915, 1.1, 132],
  ]);
  const BUBBLE = 56;
  const PILLS = 64;
  /** The band a head stays under: the pills only at a rim, on an upright phone. */
  const bandAt = (
    /** @type {number} */ W,
    /** @type {number} */ H,
    /** @type {number} */ band,
    /** @type {number | null} */ drop,
  ) => (W < H && drop !== null ? PILLS : band);
  /** Pixels from the top of an `H`-px-high screen. @param {Float32Array} m @param {number[]} p @param {number} H */
  const top = (m, p, H) => ((1 - ndc3(m, p)) / 2) * H;

  it('keeps the head under the band and the bubble above it, every frame of a pass, PC and upright', () => {
    expect(PARKING.rooms[4]).toBe('Passerelle');
    for (const hero of /** @type {const} */ (['kevin', 'charline'])) {
      const s = createSim(PARKING, hero);
      const bounds = { w: s.w, h: s.h, sky: 0 };
      const views = DEVICES.map(([name, W, H, lift, band]) => {
        const cam = new Camera();
        cam.snap(s.hero.x, s.hero.y + 3);
        return { name, W, H, lift, band, cam, frames: 0, under: 0 };
      });
      let f = 0;
      for (const run of ROUTES[`parking ${hero}`].split(' ')) {
        const [bits, n] = run.split('*').map(Number);
        const inp = /** @type {import('../src/game/sim.js').Input} */ (
          Object.fromEntries(KEYS.map((k, i) => [k, Boolean(bits & (1 << i))]))
        );
        for (let k = 0; k < n; k++) {
          f++;
          step(s, inp);
          const h = s.hero;
          const drop = dropAhead(s);
          const ceiling = ceilingThreat(s);
          const mid = h.x + HERO.w / 2;
          for (const v of views) {
            const land = h.state === 'air' && v.W < v.H ? landingProbe(s) : null;
            const focus = {
              x: mid,
              y: h.y - v.lift,
              facing: h.facing,
              peek: h.peek ?? 0,
              drop,
              ceiling,
              pads: v.lift,
              land,
            };
            const m = v.cam.update(1 / 60, v.W / v.H, focus, bounds).viewProj;
            if (mid < 80 || mid > 100 || h.state === 'dead') continue;
            v.frames++;
            const tag = `${hero} ${v.name} frame ${f} at ${h.x.toFixed(2)},${h.y.toFixed(2)}`;
            const head = top(m, [mid, h.y + HERO.h, 0], v.H);
            expect(head, `${tag}: head under the HUD and the toast`).toBeGreaterThanOrEqual(
              bandAt(v.W, v.H, v.band, drop),
            );
            if (head < v.band) v.under++;
            // The bubble's tail (main.js bubbleAnchor, 2.1 over the feet), kept 8 px from
            // the top: its bottom stays over the head.
            const tail = top(m, [mid, h.y + 2.1, 0], v.H);
            expect(Math.max(tail, 8 + BUBBLE), `${tag}: bubble`).toBeLessThanOrEqual(head);
          }
        }
      }
      for (const v of views) {
        expect(v.frames, `${hero} ${v.name}: a pass`).toBeGreaterThan(100);
        // Under the toast's two lines but at the rim of the deepest pit: a few frames only.
        expect(v.under / v.frames, `${hero} ${v.name}: under the toast`).toBeLessThanOrEqual(0.05);
      }
    }
  });

  it('keeps the head under the band standing anywhere on the walkway, a drop ahead or not', () => {
    const s = sim(PARKING, 'kevin');
    const bounds = { w: s.w, h: s.h, sky: 0 };
    let spots = 0;
    for (let c = 80; c < 100; c++) {
      if (!solid(s, c, 7) || solid(s, c, 8)) continue;
      for (const facing of [1, -1]) {
        Object.assign(s.hero, {
          x: c + 0.5 - HERO.w / 2,
          y: 8,
          vx: 0,
          vy: 0,
          facing,
          state: 'ground',
        });
        spots++;
        for (const [name, W, H, lift, band] of DEVICES) {
          const drop = dropAhead(s);
          const focus = { x: c + 0.5, y: 8 - lift, facing, drop, pads: lift };
          const { out } = settle(W / H, focus, bounds);
          const head = top(out.viewProj, [c + 0.5, 8 + HERO.h, 0], H);
          expect(head, `${name} column ${c} facing ${facing}`).toBeGreaterThanOrEqual(
            bandAt(W, H, band, drop),
          );
        }
      }
    }
    expect(spots).toBeGreaterThan(10);
  });
});
