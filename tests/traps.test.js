import { describe, expect, it } from 'vitest';
import {
  POOL_HALF_DEPTH,
  SIGNALS,
  PIT_GLOW,
  SHAFT_DEPTH,
  SPARK_WINDOW,
  camView,
  INVITE_LOOK,
  WET_SHINE,
  drawPits,
  drawThing,
  pitGlowAt,
  pitLights,
  incomingSide,
  pitRuns,
  signalAt,
  sparkAt,
  watchCamera,
  zoneSpan,
} from '../src/app/draw-things.js';
import { LEVELS } from '../src/data/levels/index.js';
import {
  DT,
  HARDCORE_TRAPS as SIM_HARDCORE,
  HERO,
  TILE,
  createSim,
  setHardcore,
  step,
  tileAt,
} from '../src/game/sim.js';
import {
  HARDCORE_TRAPS,
  PERIOD,
  PANEL_NEAR,
  PRINTER_HALF,
  SPRINKLER,
  WET,
  phaseOf,
  slabCover,
  warnMark,
  safeFloor,
  sinceSpray,
  wetSpan,
  wetUnder,
} from '../src/game/traps.js';
import {
  EDGE_MODELS,
  FONT,
  PIT,
  PIT_MODELS,
  SIGN_ROWS,
  SIGN_TEXT,
  SLAB_GLOW,
} from '../src/gfx/things.js';
import { rgb } from '../src/gfx/voxels.js';
import { IDLE, fill, has, input, room, run, runUntil, sim, throwCr } from './mechanics-kit.js';

/** @typedef {import('./mechanics-kit.js').Sim} Sim */

/** @param {Sim} s @param {string} kind */
const find = (s, kind) => {
  const t = s.things.find((k) => k.kind === kind);
  if (!t) throw new Error(`no ${kind}`);
  return t;
};

/**
 * Pins the hero at x on the floor with no invulnerability, steps once, and reports
 * whether the step hurt.
 * @param {Sim} s @param {number} x
 */
function standAndStep(s, x) {
  Object.assign(s.hero, { x, y: 3, vx: 0, vy: 0, state: 'ground', invuln: 0, hearts: 4 });
  return has(run(s, IDLE, 1), 'hurt');
}

describe('warnings in « Sans filet » (PE-1)', () => {
  /**
   * Seconds between a trap's first warning (telegraph or crack) and the event that
   * makes it dangerous, in « Sans filet » or not.
   * @param {import('../src/game/world.js').LevelDef} def @param {string} danger
   * @param {number} from First step a warning counts from (a cycle may start mid-warning).
   * @param {boolean} hardcore
   */
  function warning(def, danger, from, hardcore) {
    const s = sim(def, 'kevin');
    if (hardcore) setHardcore(s);
    s.assist = true;
    let warned = -1;
    for (let f = 1; f <= 60 * 8; f++) {
      s.hero.invuln = 99;
      step(s, IDLE);
      for (const e of s.events) {
        if (f >= from && warned < 0 && (e.type === 'telegraph' || e.type === 'crack')) warned = f;
        if (warned >= 0 && e.type === danger) return (f - warned) * DT;
      }
    }
    return Infinity;
  }
  /** @type {[string, import('../src/game/world.js').LevelDef, string, number][]} */
  const TRAPS = [
    [
      'drawer',
      room(16, [
        ['#', 3, 3],
        ['d', 4, 3],
        ['S', 12, 3],
      ]),
      'drawerOut',
      2,
    ],
    [
      'sprinkler',
      room(16, [
        ['w', 8, 10],
        ['S', 2, 3],
      ]),
      'sprayOn',
      2,
    ],
    [
      'printer',
      room(16, [
        ['P', 8, 3],
        ['S', 2, 3],
      ]),
      'paperShot',
      2,
    ],
    [
      'beamer',
      room(16, [
        ['J', 8, 3],
        ['S', 2, 3],
      ]),
      'bossThrow',
      2,
    ],
    [
      'chair',
      room(16, [
        ['c', 11, 3],
        ['S', 6, 3],
      ]),
      'chairRoll',
      1,
    ],
    [
      'loose',
      room(16, [
        ['-', 6, 2],
        ['S', 6, 3],
      ]),
      'collapse',
      1,
    ],
    [
      'trapdoor',
      room(16, [
        ['L', 6, 2],
        ['S', 6, 3],
      ]),
      'trapdoor',
      1,
    ],
  ];

  it('warns at least 0.4 s ahead in « Sans filet » too', () => {
    // One speed-up for the step loop and the warnings.
    expect(HARDCORE_TRAPS).toBe(SIM_HARDCORE);
    for (const [name, def, danger, from] of TRAPS) {
      const normal = warning(def, danger, from, false);
      const fast = warning(def, danger, from, true);
      expect(fast, name).toBeGreaterThanOrEqual(0.4 - 1e-9);
      // No longer than in normal mode (give or take a step): « Sans filet » stays the harder one.
      expect(fast, name).toBeLessThanOrEqual(normal + DT + 1e-9);
    }
  });

  it('keeps the rest of each cycle faster in « Sans filet »', () => {
    // The drawer still slams out more often: only its rattle is kept long enough.
    const def = TRAPS[0][1];
    /** @param {boolean} hc */
    const outs = (hc) => {
      const s = sim(def, 'kevin');
      if (hc) setHardcore(s);
      s.assist = true;
      let n = 0;
      for (let f = 0; f < 60 * 30; f++) {
        s.hero.invuln = 99;
        step(s, IDLE);
        n += s.events.filter((e) => e.type === 'drawerOut').length;
      }
      return n;
    };
    expect(outs(true)).toBeGreaterThan(outs(false));
  });
});

describe('hidden trapdoor', () => {
  // Trapdoor at column 5 over live cables.
  const def = room(12, [
    ['S', 2, 3],
    ['L', 5, 2],
    ['^', 5, 1],
  ]);

  it('looks like floor, gives way after being stepped on, and re-arms on respawn', () => {
    const s = sim(def);
    const door = find(s, 'loose');
    expect(door.hidden).toBe(true);
    expect(tileAt(s, 5, 2)).toBe(TILE.LOOSE);
    s.hero.x = 5.19;
    const first = run(s, IDLE, 1);
    expect(has(first, 'crack')).toBe(true);
    expect(door.state).toBe('shaking');

    const fall = runUntil(s, IDLE, () => door.state === 'falling', 60);
    expect(fall.ok).toBe(true);
    expect(fall.frames).toBeGreaterThan(20);
    expect(has(fall.events, 'trapdoor')).toBe(true);
    expect(tileAt(s, 5, 2)).toBe(TILE.EMPTY);

    const death = runUntil(s, IDLE, (x) => x.hero.state === 'dead', 120);
    expect(death.ok).toBe(true);
    const back = runUntil(s, IDLE, (x) => x.hero.state !== 'dead', 200);
    expect(has(back.events, 'respawn')).toBe(true);
    expect(s.hero.x).toBeCloseTo(2.2, 5);
    expect(door.state).toBe('idle');
    expect(door.y).toBe(2);
    expect(tileAt(s, 5, 2)).toBe(TILE.LOOSE);
  });
});

describe('office chair', () => {
  // Chair at column 6, a shelf (top y = 7) to get out of its way.
  const def = room(20, [['S', 14, 3], ['c', 6, 3], ...fill('#', 13, 16, 6, 6)]);

  it('wobbles first, then rolls towards the hero and stops against the wall', () => {
    const s = sim(def);
    const chair = find(s, 'chair');
    const near = runUntil(s, input({ left: true }), () => chair.state === 'wobble', 240);
    expect(near.ok).toBe(true);
    expect(has(near.events, 'telegraph')).toBe(true);
    // Out of the way on the shelf.
    Object.assign(s.hero, { x: 14.2, y: 7, vx: 0, vy: 0, state: 'ground' });

    const wobble = runUntil(s, IDLE, () => chair.state !== 'wobble', 60);
    expect(wobble.frames).toBeGreaterThan(20);
    expect(chair.x).toBe(6.5);
    expect(chair.state).toBe('rolling');
    expect(chair.vx).toBeGreaterThan(0);

    const roll = runUntil(s, IDLE, () => chair.state !== 'rolling', 240);
    expect(roll.ok).toBe(true);
    expect(has(roll.events, 'chairBump')).toBe(true);
    expect(chair.state).toBe('idle');
    expect(chair.vx).toBe(0);
    // Against the right wall (column 19), never inside it.
    expect(chair.x).toBeGreaterThan(18.4);
    expect(chair.x + 0.3).toBeLessThanOrEqual(19);
    expect(s.hero.hearts).toBe(4);
  });
});

describe('office chair consistency', () => {
  /** A chair charging a hero standing at column 11. @param {'kevin'|'charline'} hero */
  function charging(hero) {
    const s = sim(
      room(24, [
        ['S', 11, 3],
        ['c', 6, 3],
      ]),
      hero,
    );
    const chair = find(s, 'chair');
    runUntil(s, IDLE, () => chair.state === 'rolling', 400);
    return { s, chair };
  }

  for (const hero of /** @type {const} */ (['kevin', 'charline']))
    it(`can be jumped over by ${hero} with a comfortable timing window`, () => {
      let safe = 0;
      for (let wait = 0; wait < 45; wait++) {
        const { s } = charging(hero);
        run(s, IDLE, wait);
        const hearts = s.hero.hearts;
        for (let i = 0; i < 90; i++) run(s, input({ jump: i < 12 }), 1);
        if (s.hero.hearts === hearts) safe++;
      }
      expect(safe).toBeGreaterThanOrEqual(12);
    });

  it('is stopped by a CR', () => {
    const { s, chair } = charging('kevin');
    s.hero.facing = -1;
    run(s, input({ fire: true }), 1);
    runUntil(s, IDLE, () => chair.state !== 'rolling', 60);
    expect(chair.state).toBe('idle');
    expect(chair.x).toBeLessThan(s.hero.x - 0.5);
    expect(s.hero.hearts).toBe(4);
  });
});

describe('filing-cabinet drawer', () => {
  it('only hurts while it is out of the wall', () => {
    const s = sim(
      room(12, [
        ['S', 6, 3],
        ['d', 1, 3],
      ]),
    );
    const drawer = find(s, 'drawer');
    expect(drawer.dir).toBe(1);
    /** @type {Set<string>} */
    const hurtIn = new Set();
    /** @type {Set<string>} */
    const seen = new Set();
    for (let i = 0; i < 2 * 60 * 2.8; i++) {
      const hurt = standAndStep(s, 1.3);
      seen.add(drawer.state);
      if (hurt) {
        hurtIn.add(drawer.state);
        expect(drawer.w ?? 0).toBeGreaterThan(0.2);
      }
    }
    expect([...seen].sort()).toEqual(['closed', 'closing', 'out', 'rattle']);
    expect(hurtIn.has('out')).toBe(true);
    expect(hurtIn.has('closed')).toBe(false);
    expect(hurtIn.has('rattle')).toBe(false);
  });
});

describe('sprinkler', () => {
  const def = room(12, [
    ['S', 9, 3],
    ['w', 6, 10],
    ['k', 2, 3],
  ]);

  it('only hurts while spraying', () => {
    const s = sim(def);
    const sprinkler = find(s, 'sprinkler');
    expect(sprinkler.y0).toBe(3);
    /** @type {Set<string>} */
    const hurtIn = new Set();
    for (let i = 0; i < 2 * 60 * 3.2; i++) if (standAndStep(s, 6.19)) hurtIn.add(sprinkler.state);
    expect([...hurtIn]).toEqual(['on']);
  });

  it('stops for good once the water is shut off', () => {
    const s = sim(def);
    const sprinkler = find(s, 'sprinkler');
    Object.assign(s.hero, { x: 2.2 });
    const events = run(s, IDLE, 1);
    expect(has(events, 'switch')).toBe(true);
    expect(sprinkler.state).toBe('dry');
    for (let i = 0; i < 2 * 60 * 3.2; i++) expect(standAndStep(s, 6.19)).toBe(false);
    expect(sprinkler.state).toBe('dry');
  });
});

describe('projectiles a CR can parry', () => {
  it('knocks printer paper out of the air (hero one step below the printer)', () => {
    // The printer sits on a one-tile platform and fires left at the hero.
    const s = sim(room(20, [['S', 2, 3], ...fill('#', 10, 18, 3, 3), ['P', 12, 4]]));
    expect(find(s, 'printer').dir).toBe(-1);
    const shot = runUntil(s, IDLE, (x) => x.things.some((t) => t.kind === 'paper'), 400);
    expect(shot.ok).toBe(true);
    const events = throwCr(s).concat(
      runUntil(s, IDLE, (x) => !x.things.some((t) => t.kind === 'paper'), 200).events,
    );
    expect(has(events, 'parry')).toBe(true);
    expect(has(events, 'hurt')).toBe(false);
    expect(s.hero.hearts).toBe(4);
  });

  it('hits the hero with printer paper when nothing stops it', () => {
    const s = sim(room(20, [['S', 2, 3], ...fill('#', 10, 18, 3, 3), ['P', 12, 4]]));
    const r = runUntil(s, IDLE, (x) => x.hero.hearts < 4, 400);
    expect(r.ok).toBe(true);
  });

  it('never hurts a hero standing over the printer: the sheet jams (JN-16)', () => {
    // Fires left (the longer stretch of floor). Each hero, at every spot over its body,
    // for three cycles: not a heart lost. Just past its front, the sheet still hits.
    for (const hero of /** @type {const} */ (['kevin', 'charline']))
      for (let off = -PRINTER_HALF + 0.05; off < PRINTER_HALF; off += 0.1) {
        const s = sim(
          room(16, [
            ['S', 2, 3],
            ['P', 8, 3],
          ]),
          hero,
        );
        const p = find(s, 'printer');
        expect(p.dir).toBe(-1);
        const at = p.x + off - HERO.w / 2;
        let lost = false;
        for (let i = 0; i < Math.ceil((PERIOD.printer * 3) / DT); i++) {
          Object.assign(s.hero, { x: at, y: 3, vx: 0, vy: 0, state: 'ground', invuln: 0 });
          lost ||= has(run(s, IDLE, 1), 'hurt');
        }
        expect({ hero, off, lost }).toEqual({ hero, off, lost: false });
      }
    const s = sim(
      room(16, [
        ['S', 2, 3],
        ['P', 8, 3],
      ]),
    );
    const p = find(s, 'printer');
    const ahead = p.x - PRINTER_HALF - 0.15 - HERO.w / 2;
    const r = runUntil(
      s,
      (x) => {
        Object.assign(x.hero, { x: ahead, y: 3, vx: 0, vy: 0, state: 'ground' });
        return IDLE;
      },
      (x) => x.hero.hearts < 4,
      Math.ceil(PERIOD.printer / DT) + 10,
    );
    expect(r.ok).toBe(true);
  });

  it('knocks a projector KPI slide out of its arc with a well-timed CR', () => {
    const s = sim(
      room(20, [
        ['S', 2, 3],
        ['J', 14, 3],
      ]),
    );
    const shot = runUntil(s, IDLE, (x) => x.things.some((t) => t.kind === 'kpi'), 400);
    expect(shot.ok).toBe(true);
    let parried = 0;
    for (let wait = 0; wait < 60; wait++) {
      const c = structuredClone(s);
      run(c, IDLE, wait);
      const events = throwCr(c).concat(
        runUntil(c, IDLE, (x) => !x.things.some((t) => t.kind === 'kpi'), 300).events,
      );
      if (has(events, 'parry')) {
        parried++;
        expect(c.things.some((t) => t.kind === 'cr')).toBe(false);
        expect(c.hero.hearts).toBe(4);
      }
    }
    expect(parried).toBeGreaterThan(0);
  });
});

describe('falling things land like anything heavy', () => {
  it('a loose slab shatters on the floor below instead of sinking through it', () => {
    // A slab at y = 6 over open space down to the floor (top y = 3).
    const s = sim(
      room(12, [['S', 2, 3], ...fill('#', 4, 4, 6, 6), ['-', 5, 6], ...fill('#', 6, 7, 6, 6)]),
    );
    const slab = find(s, 'loose');
    slab.state = 'shaking';
    const r = runUntil(s, IDLE, () => slab.state === 'gone', 120);
    expect(r.ok).toBe(true);
    expect(has(r.events, 'smash')).toBe(true);
    expect(slab.y).toBe(3);
  });

  it('a loose slab falling on the hero hurts like a ceiling panel', () => {
    const s = sim(
      room(12, [['S', 5, 3], ...fill('#', 4, 4, 6, 6), ['-', 5, 6], ...fill('#', 6, 7, 6, 6)]),
    );
    s.hero.x = 5.19;
    find(s, 'loose').state = 'shaking';
    const r = runUntil(s, IDLE, (x) => x.hero.hearts < 4, 90);
    expect(r.ok).toBe(true);
  });

  it('a ceiling panel does not drop on a hero walking a floor further down', () => {
    // Panel at y = 10 above a shelf (top y = 7); the hero walks beneath the shelf.
    const s = sim(room(14, [['S', 2, 3], ['F', 7, 10], ...fill('#', 5, 9, 6, 6)]));
    const panel = find(s, 'panel');
    run(s, input({ right: true }), 90);
    expect(s.hero.x).toBeGreaterThan(9);
    expect(panel.state).toBe('armed');
    // On the shelf, right beneath it, it does.
    Object.assign(s.hero, { x: 7.2, y: 7, vx: 0, vy: 0, state: 'ground' });
    expect(has(run(s, IDLE, 1), 'crack')).toBe(true);
  });

  it('panels and binders hang back in place when the hero respawns', () => {
    const s = sim(
      room(14, [
        ['S', 2, 3],
        ['F', 7, 10],
        ['O', 9, 8],
      ]),
    );
    run(s, input({ right: true }), 100);
    const [panel, binders] = s.things.filter((t) => t.kind === 'panel');
    runUntil(s, IDLE, () => panel.state === 'broken' && binders.state === 'broken', 200);
    expect(panel.state).toBe('broken');
    s.hero.state = 'dead';
    s.hero.stateTime = 0;
    runUntil(s, IDLE, (x) => x.hero.state !== 'dead', 200);
    expect([panel.state, panel.y, binders.state, binders.y]).toEqual(['armed', 10, 'armed', 8]);
  });
});

describe('office chair and loose floor', () => {
  it('cracks a loose slab it rolls over and drops when it gives way; back home on respawn', () => {
    const s = sim(
      room(20, [
        ['S', 12, 3],
        ['c', 8, 3],
        ['-', 9, 2],
        ['^', 9, 1],
      ]),
    );
    const chair = find(s, 'chair');
    const slab = find(s, 'loose');
    // Parked on the slab, as after a charge.
    chair.x = 9.5;
    s.hero.x = 18;
    const r = runUntil(s, IDLE, () => !chair.alive, 120);
    expect(r.ok).toBe(true);
    expect(has(r.events, 'crack')).toBe(true);
    expect(slab.state).not.toBe('idle');
    s.hero.state = 'dead';
    s.hero.stateTime = 0;
    runUntil(s, IDLE, (x) => x.hero.state !== 'dead', 200);
    expect([chair.alive, chair.x, chair.y, chair.state]).toEqual([true, 8.5, 3, 'idle']);
  });
});

describe('knockback', () => {
  it('throws the hero away from the trap, whichever way the hero faces', () => {
    for (const facing of [1, -1]) {
      const s = sim(
        room(12, [
          ['S', 6, 3],
          ['d', 1, 3],
        ]),
      );
      runUntil(s, IDLE, () => (find(s, 'drawer').w ?? 0) > 0.8, 400);
      Object.assign(s.hero, { x: 1.3, facing, invuln: 0 });
      run(s, IDLE, 1);
      expect(s.hero.hearts).toBe(3);
      // The drawer comes out of the left wall: the hero flies right.
      expect(s.hero.vx).toBeGreaterThan(0);
    }
  });
});

describe('water-cooler bottle', () => {
  const def = room(16, [
    ['S', 2, 3],
    ['R', 10, 3],
    ['K', 3, 3],
  ]);

  it('only hurts where the bottle is (0.6 across)', () => {
    const s = sim(def);
    const bottle = find(s, 'bottle');
    bottle.state = 'rolling';
    bottle.vx = 0;
    s.things = s.things.filter((t) => t.kind !== 'key');
    // 0.36 from its centre (one step rolls it a hair closer): clear of it.
    Object.assign(s.hero, { x: bottle.x - 0.36 - HERO.w, invuln: 0 });
    run(s, IDLE, 1);
    expect(s.hero.hearts).toBe(4);
    // A toe against it does no harm (IN-15: the hurt box is narrower than the body)...
    Object.assign(s.hero, { x: bottle.x - 0.25 - HERO.w, invuln: 0 });
    run(s, IDLE, 1);
    expect(s.hero.hearts).toBe(4);
    // ...a foot into it does.
    Object.assign(s.hero, { x: bottle.x - 0.12 - HERO.w, invuln: 0 });
    run(s, IDLE, 1);
    expect(s.hero.hearts).toBe(3);
  });

  it('bursts under a CR while still on its shelf', () => {
    const s = sim(
      room(16, [
        ['S', 2, 3],
        ['R', 10, 3],
      ]),
    );
    const events = throwCr(s).concat(run(s, IDLE, 60));
    expect(has(events, 'splash')).toBe(true);
    expect(find(s, 'bottle').state).toBe('burst');
  });
});

describe('rolling things run into people', () => {
  it('a rolling bottle bowls over someone in its way, like the hero, and bursts on a chair', () => {
    const s = sim(
      room(20, [
        ['S', 2, 3],
        ['c', 5, 3],
        ['n', 9, 3],
        ['R', 14, 3],
      ]),
    );
    const colleague = find(s, 'colleague');
    colleague.vx = 0;
    s.hero.x = 17;
    const bottle = find(s, 'bottle');
    bottle.state = 'rolling';
    const r = runUntil(s, IDLE, () => bottle.state === 'burst', 180);
    expect(r.ok).toBe(true);
    expect(has(r.events, 'meeting')).toBe(true);
    expect(colleague.state).toBe('meeting');
    // Past the colleague, stopped by the chair.
    expect(bottle.x).toBeLessThan(colleague.x);
    expect(bottle.x).toBeGreaterThan(find(s, 'chair').x);
  });

  it('a charging chair stops against someone in its way', () => {
    const s = sim(
      room(24, [
        ['S', 18, 3],
        ['c', 6, 3],
        ['i', 12, 3],
      ]),
    );
    const chair = find(s, 'chair');
    const intern = find(s, 'intern');
    Object.assign(intern, { vx: 0, state: 'stunned', t: -100 });
    Object.assign(chair, { state: 'rolling', vx: 6.5 });
    const r = runUntil(s, IDLE, () => chair.state !== 'rolling', 120);
    expect(r.ok).toBe(true);
    expect(chair.x).toBeLessThan(intern.x);
    expect(has(r.events, 'chairBump')).toBe(true);
  });

  it('a charging chair that rams the hero stops there', () => {
    const s = sim(
      room(24, [
        ['S', 12, 3],
        ['c', 6, 3],
      ]),
    );
    const chair = find(s, 'chair');
    Object.assign(chair, { state: 'rolling', vx: 6.5 });
    const r = runUntil(s, IDLE, () => chair.state !== 'rolling', 120);
    expect(r.ok).toBe(true);
    expect(s.hero.hearts).toBe(3);
    expect(chair.x).toBeLessThan(13);
  });
});

describe('sprinkler water', () => {
  it('splashes on top of archive boxes, and down to the floor once they are knocked out', () => {
    const s = sim(room(12, [['S', 2, 3], ['w', 6, 10], ...fill('A', 6, 6, 3, 4)]), 'kevin');
    const sprinkler = find(s, 'sprinkler');
    run(s, IDLE, 1);
    expect(sprinkler.y0).toBe(5);
    throwCr(s);
    run(s, IDLE, 60);
    expect(sprinkler.y0).toBe(3);
  });
});

describe('water-cooler bottle support', () => {
  it('falls and bursts when the archive boxes under it are knocked out', () => {
    const s = sim(room(16, [['S', 2, 3], ...fill('A', 8, 8, 3, 4), ['R', 8, 5]]), 'kevin');
    const bottle = find(s, 'bottle');
    const events = throwCr(s).concat(runUntil(s, IDLE, () => bottle.state === 'burst', 120).events);
    expect(has(events, 'archive')).toBe(true);
    expect(has(events, 'splash')).toBe(true);
  });
});

describe('one warning language: amber arming, red live, white recovering', () => {
  /**
   * Steps a periodic trap's room through two cycles, recording at each step the
   * drawn signal and whether the trap could hurt (drawer out, spray on) or fired.
   * @param {import('./mechanics-kit.js').Mark[]} marks @param {'drawer'|'sprinkler'|'printer'|'beamer'} kind
   * @param {(s: Sim, t: import('../src/game/sim.js').Thing) => boolean} danger
   */
  function trace(marks, kind, danger) {
    const s = sim(room(20, marks));
    const trap = find(s, kind);
    /** @type {{state: string, danger: boolean}[]} */
    const out = [];
    for (let i = 0; i < 2 * 60 * PERIOD[kind]; i++) {
      run(s, IDLE, 1);
      const sig = signalAt(kind, phaseOf(s, trap, PERIOD[kind]));
      out.push({ state: sig.state, danger: danger(s, trap) });
    }
    return out;
  }

  /** @param {{state: string, danger: boolean}[]} steps */
  function check(steps) {
    // Every dangerous step is drawn red, and the step before danger starts is amber
    // after at least 0.6 s of amber.
    for (let i = 1; i < steps.length; i++) {
      if (steps[i].danger) expect(steps[i].state).toBe('live');
      if (steps[i].state === 'live' && steps[i - 1].state !== 'live') {
        let amber = 0;
        for (let j = i - 1; j >= 0 && steps[j].state === 'arm'; j--) amber++;
        if (i > 60) expect(amber / 60).toBeGreaterThanOrEqual(0.6 - 1e-9);
      }
    }
    // After live comes white, then rest: never straight from red to nothing.
    const order = steps.map((x) => x.state).filter((x, i, a) => x !== a[i - 1]);
    for (let i = 0; i + 1 < order.length; i++) {
      if (order[i] === 'live') expect(order[i + 1]).toBe('recover');
      if (order[i] === 'arm') expect(order[i + 1]).toBe('live');
    }
    expect(new Set(order)).toEqual(new Set(['idle', 'arm', 'live', 'recover']));
  }

  it('drawer: amber well before it rattles out, red while it is out', () => {
    check(
      trace(
        [
          ['S', 8, 3],
          ['d', 1, 3],
        ],
        'drawer',
        (_, t) => (t.w ?? 0) > 0.2 && t.state !== 'rattle',
      ),
    );
  });

  it('sprinkler: amber while it drips, red while it sprays', () => {
    check(
      trace(
        [
          ['S', 12, 3],
          ['w', 6, 10],
        ],
        'sprinkler',
        (_, t) => t.state === 'on',
      ),
    );
  });

  it('printer and projector: amber before the shot, red as it leaves', () => {
    const fired = (/** @type {string} */ kind) => (/** @type {Sim} */ s) =>
      s.events.some((e) => e.type === kind);
    check(
      trace(
        [
          ['S', 2, 3],
          ['P', 14, 3],
        ],
        'printer',
        fired('paperShot'),
      ),
    );
    check(
      trace(
        [
          ['S', 2, 3],
          ['J', 14, 3],
        ],
        'beamer',
        fired('bossThrow'),
      ),
    );
  });

  it('countdown signals cover every periodic trap and never overlap round the cycle', () => {
    for (const kind of /** @type {(keyof typeof PERIOD)[]} */ (Object.keys(PERIOD))) {
      const [arm, live, recover, end] = SIGNALS[kind];
      expect(live - arm).toBeGreaterThanOrEqual(0.6);
      expect(arm < live && live < recover && recover < end).toBe(true);
      expect(end - PERIOD[kind]).toBeLessThan(arm);
    }
  });
});

describe('incoming projectiles', () => {
  const cam = { on: true, x: 10, y: 5, hw: 7, hh: 4 };
  /** @param {Partial<import('../src/game/sim.js').Thing>} o */
  const thing = (o) =>
    /** @type {import('../src/game/sim.js').Thing} */ ({
      kind: 'paper',
      x: 0,
      y: 4,
      vx: 0,
      vy: 0,
      state: 'fly',
      t: 0,
      alive: true,
      ...o,
    });

  it('flags the edge a projectile comes in from in its last 0.6 s off screen', () => {
    // Right edge at x = 17: at 7 tiles/s, 0.6 s is 4.2 tiles out.
    expect(incomingSide(thing({ x: 20, vx: -7 }), cam)).toBe(1);
    expect(incomingSide(thing({ x: 22, vx: -7 }), cam)).toBe(0);
    expect(incomingSide(thing({ x: 0, vx: 6 }), cam)).toBe(-1);
    // Flying away, already in view, or not a projectile: nothing.
    expect(incomingSide(thing({ x: 20, vx: 7 }), cam)).toBe(0);
    expect(incomingSide(thing({ x: 12, vx: -7 }), cam)).toBe(0);
    expect(incomingSide(thing({ kind: 'cr', x: 20, vx: -7 }), cam)).toBe(0);
    expect(incomingSide(thing({ x: 20, vx: -7 }), { ...cam, on: false })).toBe(0);
  });

  it('works from the camera the main loop reports', () => {
    watchCamera(10, 5, 4 / Math.tan((15 * Math.PI) / 180), 7 / 4);
    expect(camView.hh).toBeCloseTo(4, 6);
    expect(camView.hw).toBeCloseTo(7, 6);
    expect(incomingSide(thing({ kind: 'invite', x: 19, vx: -6 }))).toBe(1);
    camView.on = false;
  });
});

describe("Rodolphe's spotlight pools stay on the stage", () => {
  it('are clipped to the arena floor and kept behind the footlights', () => {
    const s = sim(
      room(
        30,
        [
          ['S', 3, 3],
          ['X', 20, 3],
        ],
        { boss: { id: 'regionalDirector', hp: 5, arena: [12, 28] } },
      ),
    );
    // A zone reaching past both ends of the floor (13 to 29).
    const z = /** @type {import('../src/game/sim.js').Thing} */ ({
      kind: 'zone',
      x: 11,
      y: 3,
      w: 20,
      vx: 0,
      vy: 0,
      state: 'warn',
      t: 0,
      alive: true,
    });
    const [x0, x1] = zoneSpan(s, z);
    expect(x0).toBeGreaterThanOrEqual(13);
    expect(x1).toBeLessThanOrEqual(29);
    // Thirds side by side never overlap.
    const a = zoneSpan(s, { ...z, x: 13, w: 16 / 3 })[1];
    const b = zoneSpan(s, { ...z, x: 13 + 16 / 3, w: 16 / 3 })[0];
    expect(a).toBeLessThan(b);
    // The footlights stand at z = 1.18 in front of the stage floor.
    expect(POOL_HALF_DEPTH).toBeLessThan(1.18 - 0.1);
  });
});

describe('arena sign font', () => {
  it('draws É as a full-height capital E with the accent above the line', () => {
    const e = FONT['É'];
    expect(e.length).toBe(SIGN_ROWS);
    // The bottom seven rows are exactly the E: same height as every capital.
    expect(e.slice(-7)).toEqual(FONT.E);
    // An accent, then a free row before the top bar.
    expect(e[0].includes('#') && e[1].includes('#')).toBe(true);
    expect(e[2]).toBe('.....');
    for (const [ch, g] of Object.entries(FONT)) if (ch !== 'É') expect(g.length, ch).toBe(7);
    // Every caption can be lit.
    for (const text of Object.values(SIGN_TEXT))
      for (const ch of text) if (ch !== ' ') expect(FONT[ch], ch).toBeDefined();
  });
});

describe('wet floor (IN1)', () => {
  /**
   * Runs right from the start until x, lets go, and measures how far the hero slides.
   * @param {import('./mechanics-kit.js').Mark[]} marks @param {'kevin'|'charline'} hero
   */
  function stopping(marks, hero) {
    const s = sim(room(40, [['S', 2, 3], ...marks]), hero);
    runUntil(s, input({ right: true }), (k) => k.hero.x > 18);
    const x0 = s.hero.x;
    const { events } = runUntil(s, IDLE, (k) => k.hero.vx === 0, 300);
    return { s, slide: s.hero.x - x0, events };
  }

  it('reads a run of ~ as one puddle on the floor below it', () => {
    const s = sim(room(20, [['S', 2, 3], ...fill('~', 6, 9, 3, 3)]));
    const puddles = s.things.filter((t) => t.kind === 'puddle');
    expect(puddles.map((p) => [p.x, p.y, p.w])).toEqual([[6, 3, 4]]);
    // Not solid, not a hazard: just water.
    expect(tileAt(s, 7, 3)).toBe(TILE.EMPTY);
  });

  it.each(/** @type {const} */ (['kevin', 'charline']))(
    '%s slides about three times further on it, without losing the run',
    (hero) => {
      const dry = stopping([], hero);
      const wet = stopping(fill('~', 10, 30, 3, 3), hero);
      expect(dry.slide).toBeLessThan(0.5);
      expect(wet.slide).toBeGreaterThan(dry.slide * 3);
      // Readable and fair: well under two tiles, and the top speed is the same.
      expect(wet.slide).toBeLessThan(1.8);
      // Feet in the water once, then one slip as the hero lets go.
      expect(wet.events.filter((e) => e.type === 'slip').length).toBe(1);
      expect(wet.s.hero.slip).toBe(false);
    },
  );

  it('splashes as the feet first touch it, slips only when braking or turning', () => {
    const s = sim(room(40, [['S', 2, 3], ...fill('~', 8, 30, 3, 3)]));
    const run1 = runUntil(s, input({ right: true }), (k) => k.hero.x > 20);
    expect(run1.events.filter((e) => e.type === 'puddle').length).toBe(1);
    expect(has(run1.events, 'slip')).toBe(false);
    expect(s.hero.wet).toBe(true);
    // Turning around bites no harder than braking: the hero slides on.
    const turn = run(s, input({ left: true }), 6);
    expect(has(turn, 'slip')).toBe(true);
    expect(s.hero.slip).toBe(true);
    expect(s.hero.vx).toBeGreaterThan(4);
  });

  it('is slow to get going on, and jumps off it as high and as far', () => {
    const s = sim(room(40, fill('~', 6, 30, 3, 3)));
    const d = sim(room(40));
    for (const k of [s, d]) k.hero.x = 10.2;
    run(s, input({ right: true }), 6);
    run(d, input({ right: true }), 6);
    expect(s.hero.vx).toBeLessThan(d.hero.vx * 0.5);
    // At full speed, a jump is the same jump.
    run(s, input({ right: true }), 60);
    run(d, input({ right: true }), 60);
    const xs = s.hero.x,
      xd = d.hero.x;
    run(s, input({ right: true, jump: true }), 20);
    run(d, input({ right: true, jump: true }), 20);
    expect(s.hero.y).toBeCloseTo(d.hero.y, 5);
    expect(s.hero.x - xs).toBeCloseTo(d.hero.x - xd, 5);
  });

  it('is dry on a lift', () => {
    const s = sim(
      room(20, [['S', 2, 3], ...fill('~', 1, 18, 3, 3)], { lifts: [{ x: 1, y: 3, top: 6 }] }),
    );
    run(s, IDLE, 30);
    expect(s.onLift).not.toBe(null);
    expect(wetUnder(s)).toBe(null);
  });

  it('stays wet under a sprinkler for a moment after each spray', () => {
    const s = sim(
      room(16, [
        ['S', 2, 3],
        ['w', 8, 10],
      ]),
    );
    const sp = s.things.find((t) => t.kind === 'sprinkler');
    if (!sp) throw new Error('no sprinkler');
    /** @type {Set<string>} */
    const states = new Set();
    for (let i = 0; i < 60 * PERIOD.sprinkler; i++) {
      step(s, IDLE);
      const k = phaseOf(s, sp, PERIOD.sprinkler);
      const wet = wetSpan(s, sp) !== null;
      expect(wet, `phase ${k.toFixed(2)}`).toBe(k >= SPRINKLER.spray || k < WET.after);
      if (wet) states.add(sp.state);
    }
    // Wet while it sprays and while it is off after it; never while it drips (dry by then).
    expect([...states].sort()).toEqual(['off', 'on']);
    expect(WET.after).toBeLessThan(SPRINKLER.drip);
    // Standing in its puddle (the water hitting the feet aside), the floor slips.
    Object.assign(s.hero, { x: 8.5 - HERO.w / 2, y: 3, vx: 0, state: 'ground' });
    s.time += PERIOD.sprinkler - phaseOf(s, sp, PERIOD.sprinkler) + 0.2;
    expect(wetUnder(s)).toBe(sp);
  });

  it('dries up for good a moment after the water is shut off', () => {
    const s = sim(
      room(16, [
        ['w', 8, 10],
        ['k', 4, 3],
      ]),
    );
    const sp = s.things.find((t) => t.kind === 'sprinkler');
    if (!sp) throw new Error('no sprinkler');
    // Standing on the valve.
    s.hero.x = 4.2;
    // Shut off while it sprays: wet for WET.after more seconds.
    s.time = PERIOD.sprinkler * 3 - (sp.phase ?? 0) + SPRINKLER.spray + 0.3 - 1 / 60;
    step(s, IDLE);
    expect(sp.state).toBe('dry');
    expect(sinceSpray(s, sp)).toBeLessThan(0.05);
    const wetFor = runUntil(s, IDLE, () => wetSpan(s, sp) === null, 200).frames / 60;
    expect(wetFor).toBeCloseTo(WET.after, 1);
    run(s, IDLE, 600);
    expect(wetSpan(s, sp)).toBe(null);
  });

  it('drains away beside a gap, live cables or a loose slab: no puddle there', () => {
    const base = /** @type {import('./mechanics-kit.js').Mark[]} */ ([['S', 2, 3]]);
    const safe = sim(room(20, base));
    expect(safeFloor(safe, 8, 10, 3)).toBe(true);
    for (const [ch, c] of /** @type {const} */ ([
      [' ', 12],
      ['^', 6],
      ['-', 11],
    ])) {
      const s = sim(room(20, [...base, [ch, c, 2]]));
      expect(safeFloor(s, 8, 10, 3), `${ch} at ${c}`).toBe(false);
    }
    // A wall in between holds the slide: the gap behind it does not matter.
    expect(safeFloor(sim(room(20, [...base, [' ', 12, 2], ['#', 11, 3]])), 8, 10, 3)).toBe(true);
    // A sprinkler over a gap's edge leaves no wet floor.
    const s = sim(
      room(16, [
        ['S', 2, 3],
        ['w', 8, 10],
        [' ', 10, 2],
        [' ', 10, 1],
        [' ', 10, 0],
      ]),
    );
    const sp = s.things.find((t) => t.kind === 'sprinkler');
    if (!sp) throw new Error('no sprinkler');
    for (let i = 0; i < 60 * PERIOD.sprinkler; i++) {
      step(s, IDLE);
      expect(wetSpan(s, sp)).toBe(null);
    }
  });

  it('plays the same way twice (deterministic)', () => {
    const def = room(40, [['S', 2, 3], ['w', 20, 10], ...fill('~', 8, 14, 3, 3)]);
    /** @param {number} i */
    const plan = (i) => input({ right: i % 90 < 70, left: i % 90 > 80, jump: i % 120 === 60 });
    const a = sim(def, 'charline'),
      b = sim(def, 'charline');
    for (let i = 0; i < 600; i++) {
      step(a, plan(i));
      step(b, plan(i));
    }
    expect(b.hero).toEqual(a.hero);
  });

  it('is never laid by a gap, live cables or a loose slab in any stage', () => {
    for (const level of LEVELS) {
      const s = createSim(level, 'kevin');
      for (const p of s.things.filter((t) => t.kind === 'puddle'))
        expect(safeFloor(s, p.x, p.x + (p.w ?? 1), p.y), `${level.id} ${p.x}`).toBe(true);
    }
    // The tutorial shows one, away from any danger.
    const parking = LEVELS.find((l) => l.id === 'parking');
    if (!parking) throw new Error('no parking');
    expect(createSim(parking, 'kevin').things.some((t) => t.kind === 'puddle')).toBe(true);
  });
});

describe('live cables in a pit (JN-1)', () => {
  it('finds every pit of every stage once, with the drop of the walls beside it', () => {
    const def = room(20, [...fill(' ', 8, 9, 2, 2), ...fill('^', 8, 9, 1, 1)]);
    const runs = pitRuns(sim(def));
    expect(runs).toEqual([8, 10, 1, 2 - PIT.bed, 2 - PIT.bed]);
    for (const level of LEVELS) {
      const s = createSim(level, 'kevin');
      const r = pitRuns(s);
      let tiles = 0;
      for (let i = 0; i < r.length; i += 5) {
        tiles += r[i + 1] - r[i];
        for (let c = r[i]; c < r[i + 1]; c++) expect(tileAt(s, c, r[i + 2])).toBe(TILE.HAZARD);
        expect(r[i + 3]).toBeGreaterThanOrEqual(0);
        expect(r[i + 4]).toBeLessThanOrEqual(3);
      }
      let top = 0;
      for (let y = 0; y < s.h; y++)
        for (let c = 0; c < s.w; c++)
          if (tileAt(s, c, y) === TILE.HAZARD && tileAt(s, c, y + 1) !== TILE.HAZARD) top++;
      expect(tiles, level.id).toBe(top);
    }
  });

  it('draws every pit near the hero in a few dozen items at most, whatever the options', () => {
    const mesh = /** @type {any} */ ({});
    const view = /** @type {any} */ ({
      things: {
        pitCables: mesh,
        pitCables2: mesh,
        pitCables4: mesh,
        pitDrape: mesh,
        shockSign: mesh,
      },
      cube: mesh,
      glow: () => ({ mesh, model: new Float32Array(16) }),
    });
    for (const level of LEVELS) {
      const s = createSim(level, 'kevin');
      const r = pitRuns(s);
      for (let i = 0; i < r.length; i += 5) {
        s.hero.x = (r[i] + r[i + 1]) / 2;
        for (const o of [{}, { cues: true }, { flash: false, contrast: true }]) {
          Object.assign(view, { cues: false, flash: true, contrast: false }, o);
          let most = 0;
          for (let f = 0; f < 120; f++) {
            /** @type {any[]} */
            const items = [];
            drawPits(view, items, s, f / 30);
            most = Math.max(most, items.length);
          }
          expect(most, `${level.id} ${r[i]}`).toBeGreaterThan(0);
          if (!o.cues) expect(most, `${level.id} ${r[i]}`).toBeLessThan(40);
        }
      }
    }
  });

  it('lights the walls of a pit near the hero in red, two lights at most, none by a safe pit (IN-23)', () => {
    const mesh = /** @type {any} */ ({});
    const things = {
      pitCables: mesh,
      pitCables2: mesh,
      pitCables4: mesh,
      pitDrape: mesh,
      shockSign: mesh,
    };
    const view = /** @type {any} */ ({
      things,
      cube: mesh,
      glow: () => ({ mesh, model: new Float32Array(16) }),
      lights: [],
    });
    // Two pits of cables and a safe (empty) one.
    const def = room(30, [
      ...fill(' ', 5, 6, 2, 2),
      ...fill('^', 5, 6, 1, 1),
      ...fill(' ', 12, 13, 2, 2),
      ...fill('^', 12, 13, 1, 1),
      ...fill(' ', 20, 21, 2, 2),
    ]);
    const s = sim(def);
    s.hero.x = 9;
    Object.assign(view, { flash: true, contrast: false });
    drawPits(view, [], s, 1);
    expect(view.lights).toEqual(pitLights);
    const xs = pitLights.map((l) => l.pos[0]).sort((a, b) => a - b);
    expect(xs[0]).toBeGreaterThanOrEqual(5);
    expect(xs[0]).toBeLessThanOrEqual(7);
    expect(xs[1]).toBeGreaterThanOrEqual(12);
    expect(xs[1]).toBeLessThanOrEqual(14);
    for (const l of pitLights) {
      // Deep red, under the floor line (the top of the pit's walls, y 3 here), reaching
      // 2 tiles above it.
      expect(l.color[0]).toBeGreaterThan(10 * l.color[1]);
      expect(l.pos[1]).toBeGreaterThan(1);
      expect(l.pos[1]).toBeLessThan(3);
      expect(l.pos[1] + l.radius).toBeCloseTo(3 + PIT_GLOW.above);
    }
    // Added once, whatever the number of frames; same objects every frame.
    const first = pitLights[0];
    for (let f = 0; f < 30; f++) drawPits(view, [], s, f / 30);
    expect(view.lights.length).toBe(2);
    expect(pitLights[0]).toBe(first);
    // Beside the safe pit only, far from the cables: the lights go out of reach.
    const lone = sim(room(60, [...fill(' ', 50, 51, 2, 2), ...fill('^', 3, 4, 1, 1)]));
    lone.hero.x = 50;
    drawPits(view, [], lone, 2);
    for (const l of pitLights) expect(l.radius).toBe(0);
    // « Contraste élevé »: brighter.
    s.hero.x = 9;
    Object.assign(view, { flash: false, contrast: false });
    drawPits(view, [], s, 1);
    const plain = Math.max(...pitLights.map((l) => l.color[0]));
    Object.assign(view, { contrast: true });
    drawPits(view, [], s, 1);
    expect(Math.max(...pitLights.map((l) => l.color[0]))).toBeGreaterThan(plain * 1.2);
    expect(PIT_GLOW.strong).toBeGreaterThan(1);
  });

  it('pulses slowly, and without « Flashs » it never jumps from one frame to the next', () => {
    let lo = Infinity,
      hi = 0,
      jump = 0;
    for (let i = 0; i < 60 * 10; i++) {
      const k = pitGlowAt(7, i / 60, false, i % 3 === 0);
      if (i) jump = Math.max(jump, Math.abs(k - pitGlowAt(7, (i - 1) / 60, false, false)));
      lo = Math.min(lo, k);
      hi = Math.max(hi, k);
    }
    // A visible beat, slower than 1 Hz, never dark.
    expect(hi - lo).toBeGreaterThan(0.15);
    expect(PIT_GLOW.pulse / (2 * Math.PI)).toBeLessThan(1);
    expect(lo).toBeGreaterThan(0.6);
    expect(jump).toBeLessThan(0.01);
    // With « Flashs », a spark brightens it.
    expect(pitGlowAt(7, 1, true, true)).toBeGreaterThan(pitGlowAt(7, 1, true, false));
  });

  it('sparks now and then, in short crackles, the same way every time', () => {
    let on = 0,
      longest = 0,
      run = 0;
    const N = 60 * 60;
    for (let i = 0; i < N; i++) {
      const t = i / 60;
      const k = sparkAt(35, t, true);
      expect(sparkAt(35, t, true)).toBe(k);
      // A crackle flickers on and off within its window: count windows, not frames.
      if (k > 0) on++;
      run = k > 0 || (run > 0 && run < 6) ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    expect(on / N).toBeGreaterThan(0.03);
    expect(on / N).toBeLessThan(0.3);
    expect(longest / 60).toBeLessThan(SPARK_WINDOW * 0.5);
  });

  it('without « Flashs », only a slow pulse: always lit, never a flicker', () => {
    let last = sparkAt(10, 0, false);
    for (let i = 1; i < 600; i++) {
      const k = sparkAt(10, i / 60, false);
      expect(k).toBeGreaterThan(0);
      expect(Math.abs(k - last)).toBeLessThan(0.02);
      last = k;
    }
  });

  it('lays no flat orange band across the pit: it must never read as a step', () => {
    for (const len of [1, 2, 4]) {
      const b = PIT_MODELS.pitCables(len);
      let warm = 0,
        dark = 0;
      for (let v = 0; v < b.mat.length; v += 3) {
        const [r, g, bl] = [b.col[v * 4], b.col[v * 4 + 1], b.col[v * 4 + 2]];
        // Area of the triangle seen from above.
        const P = b.pos;
        const ax = P[v * 3 + 3] - P[v * 3],
          az = P[v * 3 + 5] - P[v * 3 + 2],
          bx = P[v * 3 + 6] - P[v * 3],
          bz = P[v * 3 + 8] - P[v * 3 + 2];
        const area = Math.abs(ax * bz - az * bx) / 2;
        if (b.nrm[v * 3 + 1] < 0.7) continue;
        // Warm and bright (orange, copper, amber) facing up.
        if (r > 150 && r - bl > 100 && g > 40) warm += area;
        else if (r + g + bl < 160) dark += area;
      }
      // Only bare copper ends: a few hundredths of a tile, where the old orange run
      // covered a third of every tile.
      expect(warm / len).toBeLessThan(0.02);
      expect(dark).toBeGreaterThan(warm * 5);
      // Loops rise off the tray: loose cables, not a slab.
      let top = 0;
      for (let v = 0; v < b.mat.length; v++) top = Math.max(top, b.pos[v * 3 + 1]);
      expect(top).toBeGreaterThan(0.2);
    }
    // The cables hanging over a wall and the danger sign build too.
    expect(PIT_MODELS.pitDrape().mat.length).toBeGreaterThan(0);
    expect(PIT_MODELS.shockSign().mat.length).toBeGreaterThan(0);
  });
});

describe('ceiling panels and sprinklers mark the surface below while they warn (JN-8, JN-10)', () => {
  /**
   * The mark lies on the first surface under the trap: solid ground, or the cables
   * of a pit, with nothing solid in between.
   * @param {Sim} s @param {any} th @param {number} x @param {number} from @param {string} at
   */
  const onFirstSurface = (s, th, x, from, at) => {
    const m = warnMark(s, th);
    expect(m, at).not.toBeNull();
    if (!m) return;
    expect(m.x, at).toBe(x);
    expect(m.k, at).toBeGreaterThan(0);
    const c = Math.floor(x);
    const row = m.cables ? m.y : m.y - 1;
    expect(tileAt(s, c, row), at).toBe(m.cables ? TILE.HAZARD : tileAt(s, c, row));
    if (!m.cables) expect([TILE.SOLID, TILE.LOOSE, TILE.CRATE], at).toContain(tileAt(s, c, row));
    for (let r = from; r > row; r--) expect(tileAt(s, c, r), at).toBe(TILE.EMPTY);
  };

  it('every panel of every stage marks where it lands while it shakes and falls', () => {
    let n = 0;
    for (const level of LEVELS) {
      const s = createSim(level, 'kevin');
      for (const th of s.things.filter((t) => t.kind === 'panel')) {
        for (const state of ['shaking', 'falling'])
          onFirstSurface(
            s,
            { ...th, state, t: 0.1 },
            th.x + 0.5,
            Math.ceil(th.y) - 1,
            `${level.id} x ${th.x} ${state}`,
          );
        n++;
      }
    }
    expect(n).toBeGreaterThan(10);
  });

  it('every sprinkler of every stage rings the first surface below while it drips, cables too', () => {
    let n = 0;
    for (const level of LEVELS) {
      const s = createSim(level, 'kevin');
      for (const th of s.things.filter((t) => t.kind === 'sprinkler')) {
        const at = `${level.id} x ${th.x}`;
        const k0 = phaseOf(s, th, PERIOD.sprinkler);
        // Into the drip, then into the spray: marked only during the drip.
        s.time += (SPRINKLER.drip + 0.2 - k0 + PERIOD.sprinkler) % PERIOD.sprinkler;
        onFirstSurface(s, th, th.x, Math.ceil(th.y1 ?? th.y + 1) - 1, at);
        s.time += SPRINKLER.spray - SPRINKLER.drip;
        expect(warnMark(s, th), at).toBeNull();
        s.time = 0;
        n++;
      }
    }
    expect(n).toBeGreaterThan(20);
    // T&S x 73.5 drips over the cables of a pit: the ring sits on the cables.
    const s = createSim(/** @type {any} */ (LEVELS.find((l) => l.id === 'ts')), 'kevin');
    const th = s.things.find((t) => t.kind === 'sprinkler' && t.x === 73.5);
    if (!th) throw new Error('no sprinkler at T&S x 73.5');
    s.time = (SPRINKLER.drip + 0.1 - (th.phase ?? 0) + 2 * PERIOD.sprinkler) % PERIOD.sprinkler;
    expect(warnMark(s, th)?.cables).toBe(true);
  });

  it('an armed panel shows faint dust only to a hero walking up on the floor below', () => {
    const s = createSim(/** @type {any} */ (LEVELS.find((l) => l.id === 'ts')), 'kevin');
    const th = /** @type {any} */ (s.things.find((t) => t.kind === 'panel' && t.x === 36));
    const m = /** @type {any} */ ({ ...warnMark(s, { ...th, state: 'falling' }) });
    Object.assign(s.hero, { x: th.x + 0.5 - HERO.w / 2 + PANEL_NEAR + 1, y: m.y });
    expect(warnMark(s, th)).toBeNull();
    s.hero.x -= 2;
    expect(warnMark(s, th)?.k).toBeGreaterThan(0);
    expect(warnMark(s, th)?.k).toBeLessThan(0.4);
    s.hero.y = m.y - 3;
    expect(warnMark(s, th)).toBeNull();
    expect(warnMark(s, { ...th, state: 'broken' })).toBeNull();
  });

  it('draws the mark without a frame-to-frame blink, wider in « Contraste élevé »', () => {
    const mesh = (/** @type {string} */ name) => /** @type {any} */ ({ name });
    const ringMesh = mesh('halo');
    const view = /** @type {any} */ ({
      things: { panel: mesh('panel'), boss: { halo: ringMesh } },
      props: {
        shadow: mesh('shadow'),
        binders: mesh('binders'),
        sprinkler: mesh('sprinkler'),
        spray: mesh('spray'),
        puddle: mesh('puddle'),
      },
      cube: mesh('cube'),
      glow: () => ({ mesh: mesh('glow'), model: new Float32Array(16) }),
    });
    const s = createSim(/** @type {any} */ (LEVELS.find((l) => l.id === 'ts')), 'kevin');
    const panel = /** @type {any} */ (s.things.find((t) => t.kind === 'panel'));
    const drip = /** @type {any} */ (s.things.find((t) => t.kind === 'sprinkler' && t.x === 73.5));
    s.time = (SPRINKLER.drip + 0.1 - (drip.phase ?? 0) + 2 * PERIOD.sprinkler) % PERIOD.sprinkler;
    /** @param {any} th @param {number} t @param {object} o */
    const rings = (th, t, o) => {
      Object.assign(view, { flash: true, contrast: false }, o);
      /** @type {any[]} */
      const items = [];
      drawThing(view, items, s, th, t);
      return items.filter((it) => it.mesh === ringMesh).map((it) => it.model[0]);
    };
    // A floor above the camera hides its top: the panel also marks the floor's front edge.
    Object.assign(view, { flash: true, contrast: false });
    /** @type {any[]} */
    const front = [];
    drawThing(view, front, s, { ...panel, state: 'shaking', t: 0.2 }, 1);
    expect(front.some((it) => it.mesh === view.cube && it.model[14] > 1.4)).toBe(true);
    for (const th of [
      { ...panel, state: 'shaking', t: 0.2 },
      { ...drip, state: 'drip' },
    ]) {
      expect(rings(th, 1, {}).length).toBeGreaterThan(0);
      // Flashs off: the ring holds still from one frame to the next.
      const a = rings(th, 1, { flash: false });
      const b = rings(th, 1 + 1 / 60, { flash: false });
      expect(b).toEqual(a);
      expect(Math.max(...rings(th, 1, { flash: false, contrast: true }))).toBeGreaterThan(
        Math.max(...a),
      );
    }
  });
});

describe('pit glow and shafts (AV-16, AV-17)', () => {
  const mesh = /** @type {any} */ ({});
  const cube = /** @type {any} */ ({ name: 'cube' });
  const view = /** @type {any} */ ({
    things: {
      pitCables: mesh,
      pitCables2: mesh,
      pitCables4: mesh,
      pitDrape: mesh,
      shockSign: mesh,
    },
    cube,
    glow: () => ({ mesh, model: new Float32Array(16) }),
    lights: [],
  });

  it('lights only the pit and 2 tiles above its lip: no wall further than 2 tiles from it', () => {
    for (const level of LEVELS) {
      const s = createSim(level, 'kevin');
      const r = pitRuns(s);
      for (let i = 0; i < r.length; i += 5) {
        const [c0, c1, row] = [r[i], r[i + 1], r[i + 2]];
        const wall = Math.max(r[i + 3], r[i + 4]);
        const lip = wall > 0 ? row + PIT.bed + wall : row + 1;
        for (const hx of [c0 - 3, (c0 + c1) / 2, c1 + 2]) {
          Object.assign(s.hero, { x: hx, y: row + 1 });
          for (const contrast of [false, true]) {
            Object.assign(view, { theme: level.theme ?? 'office', flash: true, contrast });
            drawPits(view, [], s, 1);
            const l = pitLights.find((L) => L.radius > 0 && L.pos[0] >= c0 && L.pos[0] <= c1);
            if (!l) continue;
            const at = `${level.id} pit ${c0}`;
            expect(l.pos[1], at).toBeLessThan(lip);
            expect(l.pos[1] + l.radius, at).toBeLessThanOrEqual(lip + PIT_GLOW.above + 1e-9);
            // The back wall 2 tiles past either end of the pit gets no light at all.
            for (const x of [c0 - 2, c1 + 2])
              expect(Math.hypot(x - l.pos[0], -2.4 - l.pos[2]), at).toBeGreaterThan(l.radius);
          }
        }
      }
    }
  });

  it('is dimmer in a light office than in the dark data centre', () => {
    const s = sim(room(20, [...fill(' ', 8, 9, 2, 2), ...fill('^', 8, 9, 1, 1)]));
    s.hero.x = 8;
    Object.assign(view, { theme: 'office', flash: false, contrast: false });
    drawPits(view, [], s, 1);
    /** The red of the light on this pit (the other slot is parked, its colour stale). */
    const red = () => Math.max(...pitLights.filter((l) => l.radius > 0).map((l) => l.color[0]));
    const office = red();
    Object.assign(view, { theme: 'datacenter' });
    drawPits(view, [], s, 1);
    expect(red()).toBeGreaterThan(office * 1.4);
  });

  it('every pit over the void of an open stage stands on a shaft running out of sight', () => {
    let n = 0;
    for (const level of LEVELS) {
      const s = createSim(level, 'kevin');
      const r = pitRuns(s);
      for (let i = 0; i < r.length; i += 5) {
        const [c0, c1, row] = [r[i], r[i + 1], r[i + 2]];
        s.hero.x = (c0 + c1) / 2;
        /** @type {any[]} */
        const items = [];
        drawPits(view, items, s, 1);
        const shafts = items.filter(
          (it) => it.mesh === cube && it.model[5] > 1 && Math.abs(it.model[12] - s.hero.x) < 0.01,
        );
        if (!s.open || tileAt(s, c0, row - 1) !== TILE.EMPTY) {
          expect(shafts, `${level.id} pit ${c0}`).toEqual([]);
          continue;
        }
        n++;
        expect(shafts.length, `${level.id} pit ${c0}`).toBe(1);
        const m = shafts[0].model;
        expect(m[13] + m[5] / 2).toBeCloseTo(row);
        // Down to solid ground, or out of sight.
        const bottom = Math.round(m[13] - m[5] / 2);
        expect(bottom <= row - SHAFT_DEPTH + 1 || tileAt(s, c0, bottom - 1) !== TILE.EMPTY).toBe(
          true,
        );
        expect(m[0]).toBeCloseTo(c1 - c0);
      }
    }
    // The rooftop's Toiture technique pit (x 48–50) at least.
    expect(n).toBeGreaterThan(0);
  });

  it('glows red on the roof too: lit from in front, where the faces in view look (AV-17)', () => {
    // On an open stage nothing stands behind a pit: a light behind the building's face
    // (z 1.4) lit only faces the camera never sees (the tour 13 capture: no red at all).
    const roof = LEVELS.find((l) => l.open);
    if (!roof) throw new Error('no open stage');
    const s = createSim(roof, 'kevin');
    const r = pitRuns(s);
    let n = 0;
    for (let i = 0; i < r.length; i += 5) {
      const [c0, c1, row] = [r[i], r[i + 1], r[i + 2]];
      const wall = Math.max(r[i + 3], r[i + 4]);
      const lip = wall > 0 ? row + PIT.bed + wall : row + 1;
      Object.assign(s.hero, { x: c0 - 1, y: lip });
      Object.assign(view, { theme: roof.theme, flash: false, contrast: false });
      drawPits(view, [], s, 1);
      const l = pitLights.find((L) => L.radius > 0 && L.pos[0] >= c0 && L.pos[0] <= c1);
      expect(l, `rooftop pit ${c0}`).toBeDefined();
      if (!l) continue;
      n++;
      const at = `rooftop pit ${c0}`;
      // In front of the building's face, so the faces that look at the camera catch it.
      expect(l.pos[2], at).toBeGreaterThan(1.4);
      // The face of the wall beside the pit, a tile under its lip, is inside the light (a
      // third of its reach to spare, even beside a pit flush with the floor).
      const d = Math.hypot(c0 - 0.3 - l.pos[0], lip - 1 - l.pos[1], 1.4 - l.pos[2]);
      expect(d / l.radius, at).toBeLessThan(0.7);
      // Brighter than indoors, under the sky.
      expect(l.color[0], at).toBeGreaterThan(GLOW_INDOOR);
      // AV-16 still: no higher than PIT_GLOW.above over the lip.
      expect(l.pos[1] + l.radius, at).toBeLessThanOrEqual(lip + PIT_GLOW.above + 1e-9);
    }
    expect(n).toBeGreaterThan(0);
  });
});

/** The red of a pit light indoors at full pulse (data centre), for comparison. */
const GLOW_INDOOR = 1.6;

/** Relative luminance of a tint (clamped to 1). @param {number[]} c */
const lumOf = (c) =>
  0.2126 * Math.min(1, c[0]) + 0.7152 * Math.min(1, c[1]) + 0.0722 * Math.min(1, c[2]);
/** WCAG contrast of two tints. @param {number[]} a @param {number[]} b */
const ratio = (a, b) => {
  const [x, y] = [lumOf(a), lumOf(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/** The white office wall of the COPIL corridor (JN-13), as the naive player saw it. */
const WHITE_WALL = [0.9, 0.9, 0.9];

describe('the visio invitation and the wet floor read before they cost (JN-13, JN-14)', () => {
  const mesh = (/** @type {string} */ name) => /** @type {any} */ ({ name });
  const view = /** @type {any} */ ({
    things: { wetSign: mesh('wetSign'), boss: { halo: mesh('halo') } },
    props: {
      invite: mesh('invite'),
      sprinkler: mesh('sprinkler'),
      spray: mesh('spray'),
      puddle: mesh('puddle'),
    },
    cube: mesh('cube'),
    glow: () => ({ mesh: mesh('glow'), model: new Float32Array(16) }),
  });

  it('draws the invitation big, on a violet badge with a dark rim, a streak behind it (JN-13)', () => {
    const s = sim(room(30, [['S', 2, 3]]));
    for (const dir of [1, -1]) {
      const th = /** @type {any} */ ({
        kind: 'invite',
        x: 15,
        y: 4.15,
        vx: dir * 6,
        vy: 0,
        state: 'fly',
        t: 0.3,
        alive: true,
      });
      /** @type {any[]} */
      const items = [];
      drawThing(view, items, s, th, 1);
      const env = items.find((it) => it.mesh.name === 'invite');
      expect(env).toBeDefined();
      // Bigger than the model.
      expect(Math.hypot(env.model[0], env.model[1])).toBeCloseTo(INVITE_LOOK.scale);
      const cubes = items.filter((it) => it.mesh.name === 'cube');
      // Badge and rim behind the envelope, the rim larger and dark.
      const plates = cubes
        .filter(
          (it) =>
            it.model[14] < 0 &&
            Math.abs(it.model[13] - th.y) < 0.01 &&
            Math.abs(it.model[12] - th.x) < 0.01,
        )
        .sort(
          (a, b) =>
            Math.abs(b.model[0]) +
            Math.abs(b.model[4]) -
            Math.abs(a.model[0]) -
            Math.abs(a.model[4]),
        );
      expect(plates.length).toBe(2);
      const [rim, badge] = plates;
      // Readable on a white wall: the rim stands out from it, the badge from the rim.
      expect(ratio(rim.tint, WHITE_WALL)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(badge.tint, rim.tint)).toBeGreaterThanOrEqual(3);
      // The streak: INVITE_LOOK.streak bars behind it, against the way it flies.
      const streak = cubes.filter((it) => !plates.includes(it));
      expect(streak.length).toBe(INVITE_LOOK.streak);
      for (const b of streak) expect(Math.sign(b.model[12] - th.x)).toBe(-dir);
    }
  });

  it('says « slippery » on the floor from the first frame a sprinkler wets it, never on dry floor (JN-14)', () => {
    let wet = 0,
      dry = 0;
    for (const level of LEVELS) {
      const s = createSim(level, 'kevin');
      s.assist = true;
      const sprinklers = s.things.filter((t) => t.kind === 'sprinkler');
      if (!sprinklers.length) continue;
      // Two cycles of the real simulation, every sprinkler drawn on every step.
      for (let f = 0; f < PERIOD.sprinkler * 120; f++) {
        step(s, IDLE);
        for (const th of sprinklers) {
          /** @type {any[]} */
          const items = [];
          drawThing(view, items, s, th, s.time);
          const sign = items.some((it) => it.mesh.name === 'wetSign');
          const shine = items.filter(
            (it) => it.mesh.name === 'cube' && Math.abs(it.model[0] - 2 * WET_SHINE.reach) < 1e-6,
          );
          if (wetSpan(s, th)) {
            wet++;
            expect(sign, `${level.id} x ${th.x} at ${s.time.toFixed(2)}`).toBe(true);
            expect(shine.length).toBe(2);
          } else {
            dry++;
            expect(sign).toBe(false);
          }
        }
      }
    }
    expect(wet).toBeGreaterThan(20);
    expect(dry).toBeGreaterThan(wet);
  });
});

describe('IN-47 a slab that shows what it covers', () => {
  it('tints the cracks of a slab over cables red, over a step none', () => {
    // x 4: slab over cables; x 6: over a one-tile step; x 8: a slab over a slab over cables.
    const s = sim(
      room(14, [
        ['-', 4, 2],
        ['^', 4, 1],
        ['-', 6, 2],
        [' ', 6, 1],
        ['-', 8, 2],
        ['-', 8, 1],
        ['^', 8, 0],
      ]),
    );
    const at = (/** @type {number} */ x) => slabCover(s, { x, y: 2 });
    expect([at(4), at(6), at(8)]).toEqual(['cables', null, 'cables']);
    // The void only opens under an open stage (the rooftop).
    const roof = sim({
      ...room(10, [
        ['-', 4, 2],
        [' ', 4, 1],
        [' ', 4, 0],
      ]),
      open: true,
    });
    expect(slabCover(roof, { x: 4, y: 2 })).toBe('void');
    // The glow: red over cables, night blue over the void, and lit (emissive).
    const red = rgb(SLAB_GLOW.cables);
    expect([(red >> 16) & 255, red & 255]).toEqual([255, 47]);
    const blue = rgb(SLAB_GLOW.void);
    expect(blue & 255).toBeGreaterThan((blue >> 16) & 255);
    for (const cause of /** @type {const} */ (['cables', 'void'])) {
      const b = EDGE_MODELS.slabGlow(cause, 1);
      expect(b.mat.length).toBeGreaterThan(0);
      // A part of it faces the screen on the slab's front edge (z 1.875), not only the top.
      const front = [];
      for (let i = 0; i < b.pos.length; i += 3) if (b.pos[i + 2] > 1.875) front.push(b.pos[i + 1]);
      expect(front.length).toBeGreaterThan(0);
      expect(Math.max(...front)).toBeLessThan(0);
      // Different shapes, not only colours: zigzags over cables, chevrons over the void.
      expect(b.mat.length).not.toBe(
        EDGE_MODELS.slabGlow(cause === 'void' ? 'cables' : 'void', 1).mat.length,
      );
    }
  });
});
