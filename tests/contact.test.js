import { describe, expect, it } from 'vitest';
import * as world from '../src/game/world.js';
import { HERO } from '../src/game/world.js';
import { stepIntern, stepVacuum, stepVisio } from '../src/game/enemies.js';
import { IDLE, fill, has, input, room, run, runUntil, sim } from './mechanics-kit.js';

/**
 * Forgiving contact (IN-15): the box that takes damage is smaller than the box that
 * collides, by the same margin for Kévin and Charline.
 */
const HEROES = /** @type {const} */ (['kevin', 'charline']);

/** Cables flush with the floor at columns 8–9 (floor row y = 2), heroes stand at y = 3. */
const flush = room(20, [['S', 3, 3], ...fill('^', 8, 9, 2, 2)]);
/** A wall with a live cable tile at chest height (column 8, y = 4). */
const wall = room(20, [['S', 3, 3], ...fill('#', 9, 9, 3, 6), ['^', 8, 4]]);

/**
 * Places the hero standing, its right edge at `right`, and lets a second go by.
 * @param {import('../src/game/world.js').LevelDef} def @param {'kevin'|'charline'} hero
 * @param {number} right
 */
function stand(def, hero, right) {
  const s = sim(def, hero);
  Object.assign(s.hero, { x: right - HERO.w, vx: 0, vy: 0 });
  const events = run(s, IDLE, 60);
  return { s, dead: has(events, 'death') || s.deaths > 0 };
}

describe('forgiving contact (IN-15)', () => {
  it('a toe grazing a cable tile or a trap edge does no harm, a foot inside does', () => {
    for (const hero of HEROES) {
      // A toe 0.1 tile over cables flush with the floor, the weight on the rim.
      expect(stand(flush, hero, 8.1).dead, `${hero}: toe over cables`).toBe(false);
      // The middle of the feet over the cables: the weight is on them.
      expect(stand(flush, hero, 8 + HERO.w / 2 + 0.05).dead, `${hero}: weight on cables`).toBe(
        true,
      );
      // A shoulder brushing a cable tile at chest height...
      expect(stand(wall, hero, 8.08).dead, `${hero}: shoulder brushes cables`).toBe(false);
      // ...but the body against it hurts.
      expect(stand(wall, hero, 8.25).dead, `${hero}: body against cables`).toBe(true);
    }
    // Traps and enemies: a thing at the very edge of the collision box misses the hurt box.
    const { grazes, touches, HURT_INSET } = world;
    expect(typeof grazes, 'world.grazes').toBe('function');
    const s = sim(flush);
    Object.assign(s.hero, { x: 5, y: 3 });
    const hx = 5 + HERO.w / 2;
    const edge = { x: hx + 0.2 + HERO.w / 2 - 0.05, y: 4 };
    expect(touches(s.hero, /** @type {any} */ (edge), 0.2, 0.2)).toBe(true);
    expect(grazes(s.hero, edge, 0.2, 0.2)).toBe(false);
    const inside = { x: hx + 0.2 + HERO.w / 2 - HURT_INSET.side - 0.05, y: 4 };
    expect(grazes(s.hero, inside, 0.2, 0.2)).toBe(true);
    // Above the head and under the feet, the same.
    expect(grazes(s.hero, { x: hx, y: 3 + HERO.h + 0.1 }, 0.2, 0.2)).toBe(false);
    expect(grazes(s.hero, { x: hx, y: 3 - 0.1 }, 0.2, 0.2)).toBe(false);
    expect(grazes(s.hero, { x: hx, y: 3 + HERO.h / 2 }, 0.2, 0.2)).toBe(true);
  });

  it('keeps the same margin for both heroes', () => {
    /** Furthest right edge over flush cables each hero survives (to 0.01 tile). */
    const reach = (/** @type {'kevin'|'charline'} */ hero) => {
      let right = 8;
      while (!stand(flush, hero, right + 0.01).dead && right < 9) right += 0.01;
      return right;
    };
    const k = reach('kevin');
    expect(k).toBeGreaterThan(8.2);
    expect(reach('charline')).toBeCloseTo(k, 5);
  });

  it('still sends a hero who falls into a cable pit back to the badge', () => {
    // A pit three tiles deep at columns 8–9, live cables at its bottom.
    const pit = room(20, [['S', 3, 3], ...fill(' ', 8, 9, 1, 2), ...fill('^', 8, 9, 0, 0)]);
    for (const hero of HEROES) {
      const s = sim(pit, hero);
      const r = runUntil(
        s,
        input({ right: true, down: true }),
        (x) => x.hero.state === 'dead',
        240,
      );
      expect(r.ok, hero).toBe(true);
      expect(r.events.find((e) => e.type === 'death')?.cause, hero).toBe('cables');
    }
  });

  it('a shoulder grazing an intern or a visio does no harm, a step inside does', () => {
    /** The enemies that hurt on contact: map mark, half width, step, idle state. */
    const ENEMIES = /** @type {const} */ ([
      ['i', 0.3, stepIntern, { state: 'notice', vx: 0 }],
      ['z', 0.3, stepVisio, { state: 'idle', t: 0 }],
      ['v', 0.35, stepVacuum, { state: 'walk', vx: 0 }],
    ]);
    const { HURT_INSET } = world;
    for (const hero of HEROES)
      for (const [mark, rx, stepIt, idle] of ENEMIES)
        for (const [overlap, harmed] of /** @type {const} */ ([
          [0.06, false],
          [HURT_INSET.side + 0.06, true],
        ])) {
          const s = sim(
            room(20, [
              ['S', 3, 3],
              [mark, 10, 3],
            ]),
            hero,
          );
          const t = s.things.find((k) => ['intern', 'visio', 'vacuum'].includes(k.kind));
          if (!t) throw new Error(`no ${mark}`);
          Object.assign(t, idle);
          // The hero's right edge reaches `overlap` into the enemy's side.
          Object.assign(s.hero, { x: t.x - rx - HERO.w + overlap, y: 3, vx: 0, vy: 0 });
          s.hero.invuln = 0;
          const hearts = s.hero.hearts;
          stepIt(s, t);
          expect(s.hero.hearts < hearts, `${hero} ${mark} overlap ${overlap.toFixed(2)}`).toBe(
            harmed,
          );
        }
  });
});
