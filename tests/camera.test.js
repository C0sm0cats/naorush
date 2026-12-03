import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/data/levels/index.js';
import { HERO, createSim, dropAhead, step } from '../src/game/sim.js';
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
    expect(pits).toBeGreaterThanOrEqual(13);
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
          }
        }
    }
    expect(pits).toBeGreaterThanOrEqual(13);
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

  it('turning round at a rim does not swing the view more than a tile', () => {
    // Every rim of every stage where the hero, facing out, sees a drop to show (QA-8):
    // settled facing it, then turned round on the spot (and back), the view stays put,
    // even with a shallower drop behind; walking away from the rim, it comes back up.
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
              return { x: hx, y, facing, drop: dropAhead(s) };
            };
            const back = place(x, -side);
            const out = place(x, side);
            if (out.drop === null) continue;
            // A ledge with a drop each side: the deeper one shows (settle on it first).
            if (back.drop !== null && back.drop < out.drop) continue;
            rims++;
            const tag = `${L.id} rim ${col},${y} facing ${side}`;
            const cam = new Camera();
            cam.snap(x, y);
            for (let i = 0; i < 240; i++) cam.update(1 / 60, PC, out, bounds);
            const y0 = cam.y;
            const h0 = visible(cam);
            let worst = 0;
            // Turned round for 2 s, then facing the drop again for 2 s.
            for (const focus of [back, out])
              for (let i = 0; i < 120; i++) {
                cam.update(1 / 60, PC, focus, bounds);
                worst = Math.max(worst, Math.abs(cam.y - y0), Math.abs(visible(cam) - h0));
              }
            expect(worst, tag).toBeLessThanOrEqual(1);
            // Four tiles back from the rim, the drop is let go.
            const away = place(x - side * 4, -side);
            if (away.drop !== null) continue;
            const flat = new Camera();
            flat.snap(away.x, y);
            for (let i = 0; i < 240; i++) {
              cam.update(1 / 60, PC, away, bounds);
              flat.update(1 / 60, PC, away, bounds);
            }
            expect(cam.y, `${tag}: let go`).toBeCloseTo(flat.y, 2);
          }
        }
    }
    expect(rims).toBeGreaterThanOrEqual(40);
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

describe('jumps of the solver’s route (A2, GP-5)', () => {
  // The parking, first stage: every jump of the solver's winning route, the camera
  // followed step by step as main.js feeds it; at take-off, is the landing in the frame?
  /** @type {Record<string, import('../src/game/sim.js').Input[]>} */
  const plans = {};
  const DEVICES = { pc: [1280 / 720, 0], portrait: [412 / 915, 1.1] };
  /** @param {'kevin'|'charline'} hero @param {'pc'|'portrait'} dev */
  function jumps(hero, dev) {
    const level = LEVELS[0];
    plans[hero] ??= solve(createSim(level, hero), { maxNodes: 200000 }).inputs;
    const [aspect, lift] = DEVICES[dev];
    const s = createSim(level, hero);
    const bounds = { w: s.w, h: s.h, sky: 0 };
    const cam = new Camera();
    cam.snap(s.hero.x, s.hero.y + 3);
    /** @type {Array<[number, number]>} */
    const out = [];
    /** @type {{f: number, m: Float32Array} | null} */
    let open = null;
    plans[hero].forEach((inp, f) => {
      step(s, inp);
      const h = s.hero;
      const focus = {
        x: h.x + HERO.w / 2,
        y: h.y - lift,
        facing: h.facing,
        peek: h.peek,
        drop: dropAhead(s),
      };
      const { viewProj } = cam.update(1 / 60, aspect, focus, bounds);
      if (s.events.some((e) => e.type === 'jump')) open = { f, m: Float32Array.from(viewProj) };
      else if (open && (h.state === 'ground' || h.state === 'hang') && f > open.f + 3) {
        const x = h.x + HERO.w / 2;
        out.push([ndcX(open.m, x, h.y + 0.2), ndcY(open.m, x, h.y + 0.2)]);
        open = null;
      }
    });
    return out;
  }
  const blind = (/** @type {Array<[number, number]>} */ js, edge = 1.05) =>
    js.filter(([x, y]) => Math.abs(x) > edge || Math.abs(y) > edge).length;

  it('shows where every jump of the solver’s route lands before take-off', () => {
    for (const hero of /** @type {const} */ (['kevin', 'charline'])) {
      const pc = jumps(hero, 'pc');
      expect(pc.length, hero).toBeGreaterThan(30);
      expect(blind(pc, 1.15), `${hero} pc`).toBe(0);
    }
    const k = jumps('kevin', 'portrait');
    expect(blind(k) / k.length, 'kevin portrait').toBeLessThanOrEqual(0.1);
  }, 300000);

  // Charline's running jumps carry 5 to 7 tiles: more than the 4.7-tile-wide upright view
  // can show ahead with her in it, unless the view widens (RA-8 forbids it). Open (GP-5).
  it.fails(
    'shows where Charline’s jumps land before take-off on an upright phone',
    () => {
      const c = jumps('charline', 'portrait');
      expect(blind(c) / c.length).toBeLessThanOrEqual(0.1);
    },
    300000,
  );
});
