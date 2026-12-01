import { describe, expect, it } from 'vitest';
import { CAST_HEADROOM, clearFloor } from '../src/app/menus.js';
import { LEVELS } from '../src/data/levels/index.js';
import { createSim } from '../src/game/sim.js';
import { TILE, tileAt } from '../src/game/world.js';

describe('cast screen line-up', () => {
  it.each(LEVELS.map((l) => [l.id, l]))('leaves head room above the cast on %s', (_, level) => {
    const sim = createSim(level, 'kevin');
    const c = Math.floor(clearFloor(sim, tileAt, TILE));
    for (let k = 0; k < 6; k++) {
      expect(tileAt(sim, c + k, 2)).toBe(TILE.SOLID);
      for (let r = 3; r < 3 + CAST_HEADROOM; r++)
        expect(tileAt(sim, c + k, r), `${c + k},${r}`).toBe(TILE.EMPTY);
    }
  });
});
