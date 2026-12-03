import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DynamicResolution, SIM_DT_MAX, frameSeconds } from '../src/app/staging.js';

/**
 * Runs `seconds` of frames at `fps` and returns the render scale reached.
 * @param {number} fps @param {number} seconds
 */
function scaleAfter(fps, seconds, resolution = new DynamicResolution(), r = { scale: 1 }) {
  for (let i = 0; i < fps * seconds; i++) resolution.update(1 / fps, r);
  return r.scale;
}

describe('DynamicResolution', () => {
  it('lowers the render scale on a device stuck under 10 fps', () => {
    expect(navigator.webdriver).toBeFalsy();
    expect(scaleAfter(8, 20)).toBeLessThan(1);
    expect(scaleAfter(8, 20)).toBeCloseTo(0.55, 2);
    expect(scaleAfter(3, 30)).toBeLessThan(1);
  });

  it('still lowers it at 12 fps and keeps it at 60 fps', () => {
    expect(scaleAfter(12, 20)).toBeCloseTo(0.55, 2);
    expect(scaleAfter(60, 30)).toBe(1);
  });

  it('skips a lone freeze (tab switch) between smooth frames', () => {
    const d = new DynamicResolution();
    const r = { scale: 1 };
    for (let k = 0; k < 10; k++) {
      scaleAfter(60, 1, d, r);
      d.update(3, r);
    }
    expect(r.scale).toBe(1);
    expect(d.avg).toBeLessThan(1 / 50);
  });

  it('raises the scale back once frames are fast again', () => {
    const d = new DynamicResolution();
    const r = { scale: 1 };
    scaleAfter(8, 20, d, r);
    expect(r.scale).toBeLessThan(1);
    scaleAfter(60, 120, d, r);
    expect(r.scale).toBe(1);
  });

  it('feeds the unclamped frame time from main (PF-1)', () => {
    // main.js: the scale reads the real frame time, the simulation a step capped at SIM_DT_MAX.
    const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
    expect(main).toMatch(/const raw = frameSeconds\(now, last\);/);
    expect(main).toMatch(/resolution\.update\(raw, renderer\)/);
    expect(main).not.toMatch(/resolution\.update\(dt,/);
    // The same pipeline on a device stuck at 3 fps: lowered within 3 real seconds.
    const d = new DynamicResolution();
    const r = { scale: 1 };
    let last = 0;
    for (let now = 1000 / 3; now <= 3000; now += 1000 / 3) {
      const raw = frameSeconds(now, last);
      expect(Math.min(SIM_DT_MAX, raw)).toBe(SIM_DT_MAX);
      last = now;
      d.update(raw, r);
    }
    expect(r.scale).toBeLessThan(1);
    expect(frameSeconds(5, 10)).toBe(0);
  });
});
