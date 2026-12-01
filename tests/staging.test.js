import { describe, expect, it } from 'vitest';
import { DynamicResolution } from '../src/app/staging.js';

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
});
