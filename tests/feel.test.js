import { afterAll, describe, expect, it } from 'vitest';
import { LEVELS } from '../src/data/levels/index.js';
import { DT, HERO_STATS, createSim, setHardcore, step } from '../src/game/sim.js';
import { LANDING, landingProbe } from '../src/game/landing.js';
import { MOVES } from '../src/game/solver.js';
import { HERO, LETHAL, solid } from '../src/game/world.js';
import { IDLE, fill, has, input, room, run, runUntil, sim } from './mechanics-kit.js';

/**
 * prompt/FEEL_TARGETS.md, measured on the real simulation (createSim / step, real
 * constants, real behaviour): never a constant copied by hand. Each target keeps the
 * range the user chose; a miss is a Gameplay point, never a wider range.
 * The measured values are printed at the end (the « Mesuré » column).
 *
 * @typedef {import('./mechanics-kit.js').Sim} Sim
 * @typedef {'kevin'|'charline'} HeroId
 */

const HEROES = /** @type {const} */ (['kevin', 'charline']);
/** Float slack on a time made of whole steps. */
const EPS = 1e-9;
/** « Near the apex » for the hang time: vertical speed under this (tiles/s). */
const NEAR_APEX = 1.6;

/** @type {Record<string, Record<string, string>>} */
const measured = {};
/** @param {string} row @param {string} who @param {number | string} value @param {string} [unit] */
function note(row, who, value, unit = 's') {
  measured[row] ??= {};
  measured[row][who] = typeof value === 'number' ? `${value.toFixed(3)} ${unit}` : value;
}

afterAll(() => {
  const lines = Object.entries(measured).map(
    ([row, v]) => `| ${row} | ${v.kevin ?? ''} | ${v.charline ?? '(idem)'} |`,
  );
  console.info(['FEEL_TARGETS, measured:', '| Mesure | Kévin | Charline |', ...lines].join('\n'));
});

describe('jump timing', () => {
  /** Steps after running off an edge during which a jump still fires. @param {HeroId} hero */
  function coyote(hero) {
    const def = room(16, [...fill('#', 1, 6, 3, 5), ['S', 4, 6]]);
    let last = 0;
    for (let k = 1; k <= 20; k++) {
      const s = sim(def, hero);
      runUntil(s, input({ right: true }), (x) => x.hero.state === 'air', 120);
      // Charline's air jump would fire anyway: only the ground jump counts here.
      s.hero.airJumps = 0;
      run(s, input({ right: true }), k - 1);
      if (has(run(s, input({ right: true, jump: true }), 1), 'jump')) last = k;
      else break;
    }
    return last * DT;
  }

  it('keeps a jump 0.08 – 0.12 s after running off a ledge (coyote time)', () => {
    for (const hero of HEROES) {
      const t = coyote(hero);
      note('Coyote', hero, t);
      expect(t, hero).toBeGreaterThanOrEqual(0.08 - EPS);
      expect(t, hero).toBeLessThanOrEqual(0.12 + EPS);
    }
  });

  /** Earliest press before landing (in s) that still jumps on landing. @param {HeroId} hero */
  function buffer(hero) {
    /** Falling from y = 7 onto flat floor, air jump spent (or it would fire in the air). */
    const falling = () => {
      const s = sim(room(16, [['S', 8, 3]]), hero);
      Object.assign(s.hero, { y: 7, state: 'air', coyote: 0, fallFrom: 7, airJumps: 0 });
      return s;
    };
    const landing = runUntil(falling(), IDLE, (x) => x.hero.state === 'ground', 120).frames;
    let best = 0;
    for (let early = 0; early < landing - 1; early++) {
      const s = falling();
      run(s, IDLE, landing - early - 1);
      const events = run(s, input({ jump: true }), 1).concat(run(s, IDLE, early + 3));
      if (has(events, 'jump')) best = early;
      else break;
    }
    return best * DT;
  }

  it('remembers a jump pressed 0.10 – 0.15 s before landing', () => {
    for (const hero of HEROES) {
      const t = buffer(hero);
      note('Saut mémorisé', hero, t);
      expect(t, hero).toBeGreaterThanOrEqual(0.1 - EPS);
      expect(t, hero).toBeLessThanOrEqual(0.15 + EPS);
    }
  });

  it('starts the jump on the very step the key goes down', () => {
    for (const hero of HEROES) {
      const s = sim(room(16, [['S', 8, 3]]), hero);
      run(s, IDLE, 5);
      const r = runUntil(s, input({ jump: true }), (x) => x.hero.vy > 0, 10);
      note('Entrée → saut', hero, `${r.frames} pas`);
      expect(r.ok, hero).toBe(true);
      expect(r.frames, hero).toBeLessThanOrEqual(1);
    }
  });

  /** Peak of a standing jump, tapped for one step or held. @param {HeroId} hero @param {boolean} hold */
  function peak(hero, hold) {
    const s = sim(room(16, [['S', 7, 3]]), hero);
    let top = 0;
    let apex = 0;
    for (let i = 0; i < 120; i++) {
      step(s, input({ jump: hold || i === 0 }));
      top = Math.max(top, s.hero.y - 3);
      if (s.hero.state === 'air' && Math.abs(s.hero.vy) < NEAR_APEX) apex++;
    }
    return { top, apex: apex * DT };
  }

  it('gives a tap and a held jump heights at least 1.8× apart', () => {
    for (const hero of HEROES) {
      const short = peak(hero, false).top;
      const long = peak(hero, true).top;
      note(
        'Saut court / long',
        hero,
        `${short.toFixed(2)} / ${long.toFixed(2)} t (×${(long / short).toFixed(2)})`,
      );
      expect(long / short, hero).toBeGreaterThanOrEqual(1.8);
    }
  });

  it('hangs 0.08 – 0.15 s near the top of a held jump', () => {
    for (const hero of HEROES) {
      const { apex } = peak(hero, true);
      note('Suspension au sommet', hero, apex);
      expect(apex, hero).toBeGreaterThanOrEqual(0.08 - EPS);
      expect(apex, hero).toBeLessThanOrEqual(0.15 + EPS);
    }
  });
});

describe('running', () => {
  it('reaches full speed from a standstill within 0.15 s', () => {
    for (const hero of HEROES) {
      const s = sim(room(40, [['S', 5, 3]]), hero);
      const r = runUntil(s, input({ right: true }), (x) => x.hero.vx >= HERO_STATS[hero].run, 60);
      note('Arrêt → pleine vitesse', hero, r.frames * DT);
      expect(r.ok, hero).toBe(true);
      expect(r.frames * DT, hero).toBeLessThanOrEqual(0.15 + EPS);
    }
  });

  /** Seconds from full speed one way to full speed the other way. @param {HeroId} hero */
  function turnaround(hero) {
    const run = HERO_STATS[hero].run;
    const s = sim(room(40, [['S', 20, 3]]), hero);
    runUntil(s, input({ right: true }), (x) => x.hero.vx >= run, 60);
    const r = runUntil(s, input({ left: true }), (x) => x.hero.vx <= -run, 60);
    expect(r.ok, hero).toBe(true);
    return r.frames * DT;
  }

  it('turns around at full speed within 0.20 s, Charline faster than Kévin', () => {
    const kevin = turnaround('kevin');
    const charline = turnaround('charline');
    note('Demi-tour au sol', 'kevin', kevin);
    note('Demi-tour au sol', 'charline', charline);
    expect(kevin).toBeLessThanOrEqual(0.2 + EPS);
    expect(charline).toBeLessThanOrEqual(0.2 + EPS);
    expect(charline).toBeLessThan(kevin);
  });
});

describe('ledges', () => {
  /** Deepest clip (tiles under the ledge top) the feet still step up from. @param {HeroId} hero */
  function lip(hero) {
    let best = 0;
    for (let d = 0.01; d < 0.6; d += 0.01) {
      // A block whose top is at y = 5; the hero falls against its side, moving into it.
      const s = sim(room(16, [['S', 3, 3], ...fill('#', 10, 14, 3, 4)]), hero);
      Object.assign(s.hero, {
        x: 10 - HERO.w - 0.01,
        y: 5 - d,
        vx: HERO_STATS[hero].run,
        vy: 0,
        state: 'air',
        facing: 1,
        fallFrom: 5,
      });
      step(s, input({ right: true }));
      if (s.hero.y === 5 && s.hero.x > 10 - HERO.w) best = d;
      else break;
    }
    return best;
  }

  it('steps up onto a ledge clipped by 0.2 – 0.3 tile with the feet', () => {
    for (const hero of HEROES) {
      const d = lip(hero);
      note('Rebord pris par les pieds', hero, d, 'tuile');
      expect(d, hero).toBeGreaterThanOrEqual(0.2 - EPS);
      expect(d, hero).toBeLessThanOrEqual(0.3 + EPS);
    }
  });

  /** Seconds from the grab to standing on the ledge, up held from the grab on. @param {HeroId} hero */
  function pullUp(hero) {
    const s = createSim(room(20, fill('#', 10, 12, 3, 6)), hero);
    s.hero.x = 8.6;
    let grab = -1;
    for (let f = 1; f <= 300; f++) {
      const hanging = s.hero.state === 'hang' || s.hero.state === 'climb';
      step(s, input({ right: !hanging, jump: grab < 0, up: grab >= 0 }));
      if (grab < 0 && s.hero.state === 'hang') grab = f;
      if (grab >= 0 && s.hero.state === 'ground') return (f - grab) * DT;
    }
    return Infinity;
  }

  it('stands on the ledge within 0.35 s of the grab, Kévin heavier than Charline', () => {
    const kevin = pullUp('kevin');
    const charline = pullUp('charline');
    note('Agrippage → debout', 'kevin', kevin);
    note('Agrippage → debout', 'charline', charline);
    expect(kevin).toBeLessThanOrEqual(0.35 + EPS);
    expect(charline).toBeLessThanOrEqual(0.35 + EPS);
    expect(charline).toBeLessThan(kevin);
  });
});

describe('deaths', () => {
  /** Walks into live cables: seconds from the death until the hero can move again. @param {HeroId} hero */
  function death(hero) {
    const s = createSim(room(20, [['^', 8, 3]]), hero);
    s.hero.x = 7.8;
    let dead = -1;
    for (let f = 1; f <= 400; f++) {
      step(s, IDLE);
      if (dead < 0 && s.hero.state === 'dead') dead = f;
      if (dead >= 0 && s.hero.state === 'ground') return (f - dead) * DT;
    }
    return Infinity;
  }

  it('returns control within 1 s of a death, the fall onto the back still showing', () => {
    for (const hero of HEROES) {
      const back = death(hero);
      note('Mort → contrôle', hero, back);
      expect(back, hero).toBeLessThanOrEqual(1 + EPS);
      // The death pose (src/app/poses.js) lands on the back by 0.69 s (Kévin) and
      // 0.79 s (Charline): the pause leaves it time to read.
      expect(back, hero).toBeGreaterThanOrEqual(0.8);
    }
  });

  it('drops a jump pressed during the death (QA-4)', () => {
    for (const hero of HEROES)
      // Tapped late in the pause (0.72 – 0.84 s after the death), just before the badge.
      for (let at = 0.72; at < 0.85; at += 0.04) {
        const s = createSim(room(20, [['^', 8, 3]]), hero);
        s.hero.x = 7.8;
        expect(runUntil(s, IDLE, (x) => x.hero.state === 'dead', 30).ok).toBe(true);
        run(s, IDLE, Math.round(at / DT) - 1);
        expect(s.hero.state, `${hero} at ${at}`).toBe('dead');
        const tap = run(s, input({ jump: true }), 1);
        const back = runUntil(s, IDLE, (x) => x.hero.state !== 'dead', 30);
        expect(has([...tap, ...back.events], 'respawn'), `${hero} at ${at}`).toBe(true);
        // Back at the badge, the hero stays put: the jump was for the death, not for later.
        const after = run(s, IDLE, 20);
        expect(has(after, 'jump'), `${hero} at ${at.toFixed(2)} s`).toBe(false);
        expect(s.hero.state).toBe('ground');
        // A jump pressed once back works at once.
        expect(has(run(s, input({ jump: true }), 1), 'jump')).toBe(true);
      }
  });

  /** Highest drop onto flat floor (in 0.25-tile steps) that costs no heart. @param {HeroId} hero */
  function safeFall(hero) {
    let best = 0;
    // A shaft 30 tiles tall: floor rows y = 0..2, open above.
    const shaft = {
      map: Array.from({ length: 30 }, (_, row) => (29 - row <= 2 ? '#'.repeat(5) : '#   #')),
    };
    for (let h = 1; h <= 20; h += 0.25) {
      const s = sim(shaft, hero);
      s.hero.x = 1.5;
      Object.assign(s.hero, { y: 3 + h, state: 'air', fallFrom: 3 + h });
      const hearts = s.hero.hearts;
      runUntil(s, IDLE, (x) => x.hero.state !== 'air', 240);
      if (s.hero.hearts < hearts) break;
      best = h;
    }
    return best;
  }

  it('lets both heroes drop the same height unhurt (the player always knows)', () => {
    const kevin = safeFall('kevin');
    const charline = safeFall('charline');
    note('Chute sans dégât', 'kevin', kevin, 'tuiles');
    note('Chute sans dégât', 'charline', charline, 'tuiles');
    expect(kevin).toBe(charline);
    // Higher than any jump: landing a jump never hurts.
    expect(kevin).toBeGreaterThan(peakHeight('kevin'));
    expect(kevin).toBeGreaterThan(peakHeight('charline'));
  });

  // GP-10, IN-28: « lisible » made a number. The landing mark (landingProbe) tells what
  // the landing will cost (safe, a heart, back to the badge) as the drop begins, and on
  // a walk off a rim, while still on the floor. Measured over the solver's own moves
  // played off every rim of every stage, both heroes, against what the simulation does.
  /**
   * Plays `frames` (then `tail`) and reads the probe at the start of the last descent
   * (no jump left to change it) and on the last step on the floor.
   * @param {Sim} s @param {import('../src/game/sim.js').Input[]} frames
   * @param {import('../src/game/sim.js').Input} tail
   */
  function drop(s, frames, tail) {
    /** @type {string | null} */
    let told = null;
    /** RV-19: the probe as the game reads it (no argument: the keys held, as main.js calls it). */
    /** @type {string | null} */
    let game = null;
    /** @type {string | null} */
    let rim = null;
    /** @type {string | null} */
    let floor = null;
    let started = false,
      rising = false,
      top = 0;
    for (let i = 0; i < 260; i++) {
      const inp = frames[i] ?? tail;
      const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      if (s.hero.state === 'ground') floor = landingProbe(s, dir, inp.jump).cost;
      step(s, inp);
      const h = s.hero;
      // A death comes with its 'zap': look for the outcome first.
      for (const e of s.events) {
        if (e.type === 'death') return end(LETHAL.has(e.cause ?? '') ? 'lethal' : null);
        if (e.type === 'hardland') return end('heart');
      }
      if (s.events.some((e) => e.type === 'hurt' || e.type === 'zap')) return null;
      if (h.state === 'air') {
        if (!started) rim = floor;
        started = true;
        if (h.vy > 0) rising = true;
        else if (rising || told === null) {
          rising = false;
          told = landingProbe(s, dir, inp.jump).cost;
          game = landingProbe(s).cost;
          top = h.y;
        }
      } else if (started && (h.state === 'ground' || h.state === 'hang'))
        return top - h.y > LANDING.show ? end('safe') : null;
    }
    return null;
    /** @param {string | null} real */
    function end(real) {
      return real && told ? { real, told, game, rim } : null;
    }
  }

  it('tells before the drop whether it costs a heart, on ≥ 95 % of the solver’s drops', () => {
    const byName = Object.fromEntries(MOVES.map((m) => [m.name, m.frames]));
    /** @type {Record<string, {n: number, ok: number}>} */
    const tally = {};
    let n = 0,
      ok = 0,
      walks = 0,
      before = 0,
      game = 0;
    for (const level of LEVELS)
      for (const hero of HEROES) {
        const base = createSim(level, hero);
        // Hearts to spare, not « Détendu »: a hard landing there costs nothing (QA-11).
        base.maxHearts = base.hero.hearts = 99;
        for (let r = 1; r < base.h - 2; r++)
          for (let c = 1; c < base.w - 1; c++) {
            if (!solid(base, c, r - 1) || solid(base, c, r) || solid(base, c, r + 1)) continue;
            for (const dir of [1, -1]) {
              const next = c + dir;
              if (solid(base, next, r - 1) || solid(base, next, r) || solid(base, next, r + 1))
                continue;
              const side = dir > 0 ? 'R' : 'L';
              for (const move of ['walk', 'hop', 'jump', 'double']) {
                if (move === 'double' && side === 'L') continue;
                const s = structuredClone(base);
                Object.assign(s.hero, {
                  x: c + 0.5 - HERO.w / 2 - dir * 0.3,
                  y: r,
                  vx: 0,
                  vy: 0,
                  state: 'ground',
                  fallFrom: r,
                  facing: dir,
                });
                const d = drop(
                  s,
                  byName[move + side],
                  input(dir > 0 ? { right: true } : { left: true }),
                );
                if (!d) continue;
                n++;
                const t = (tally[d.real] ??= { n: 0, ok: 0 });
                t.n++;
                if (d.told === d.real) {
                  ok++;
                  t.ok++;
                }
                if (d.game === d.real) game++;
                if (move === 'walk') {
                  walks++;
                  if (d.rim === d.real) before++;
                }
              }
            }
          }
      }
    note('Chute : marque juste', 'kevin', `${((ok / n) * 100).toFixed(1)} % de ${n} (K + C)`);
    note('Chute : marque juste', 'charline', `au bord ${((before / walks) * 100).toFixed(1)} %`);
    expect(n).toBeGreaterThan(1000);
    expect(ok / n).toBeGreaterThanOrEqual(0.95);
    // RV-19: read as the game reads it (the keys of the last step), just as right.
    expect(game / n, `${game} / ${n}`).toBeGreaterThanOrEqual(0.95);
    // Each cost, not only the many safe landings: the costly ones read too.
    for (const cost of ['safe', 'heart', 'lethal']) {
      expect(tally[cost]?.n, `${cost} ${JSON.stringify(tally)}`).toBeGreaterThan(20);
      expect(tally[cost].ok / tally[cost].n, cost).toBeGreaterThanOrEqual(0.95);
    }
    // Walking off a rim, the mark is there on the last step on the floor.
    expect(before / walks).toBeGreaterThanOrEqual(0.95);
  }, 120000);
});

/** Peak of a held standing jump. @param {HeroId} hero */
function peakHeight(hero) {
  const s = sim(room(16, [['S', 7, 3]]), hero);
  let top = 0;
  for (let i = 0; i < 120; i++) {
    step(s, input({ jump: true }));
    top = Math.max(top, s.hero.y - 3);
  }
  return top;
}

describe('telegraphs', () => {
  /**
   * Seconds between a trap's warning (telegraph or crack) and the moment it can hurt.
   * @param {import('../src/game/world.js').LevelDef} def
   * @param {string} danger Event that starts the danger.
   * @param {number} from First step a warning counts from: a cycling trap can start
   *   the stage halfway through its warning, which is no warning at all.
   * @param {boolean} [hardcore] The "Sans filet" mode (traps run faster).
   */
  function warning(def, danger, from, hardcore = false) {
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

  /** Name, room, event that starts the danger, first step a warning counts from. */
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
    // Standing on the slab from the first step.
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

  it('warns at least 0.4 s before any trap can hurt', () => {
    for (const [name, def, danger, from] of TRAPS)
      for (const hc of [false, true]) {
        const t = warning(def, danger, from, hc);
        note(`Télégraphie ${name}${hc ? ' (Sans filet)' : ''}`, 'kevin', t);
        expect(t, `${name}${hc ? ' (Sans filet)' : ''}`).toBeGreaterThanOrEqual(0.4 - EPS);
      }
  });

  it('shakes every ceiling panel of the game at least 0.4 s before it reaches a head', () => {
    let least = Infinity;
    for (const level of LEVELS) {
      const panels = createSim(level, 'kevin').things.filter((t) => t.kind === 'panel');
      for (const p of panels) {
        const s = createSim(level, 'kevin');
        const t = s.things.find((x) => x.kind === 'panel' && x.x === p.x && x.y === p.y);
        if (!t) continue;
        // Standing on the floor right under it.
        let floor = Math.ceil(t.y) - 1;
        while (floor > 0 && !solid(s, t.x, floor - 1)) floor--;
        Object.assign(s.hero, {
          x: t.x + 0.5 - HERO.w / 2,
          y: floor,
          state: 'ground',
          vx: 0,
          vy: 0,
        });
        s.assist = true;
        const head = floor + HERO.h;
        let shook = -1;
        for (let f = 1; f <= 240; f++) {
          s.hero.invuln = 99;
          step(s, IDLE);
          if (shook < 0 && t.state === 'shaking') shook = f;
          if (shook >= 0 && t.y < head) {
            const w = (f - shook) * DT;
            if (w < least) least = w;
            expect(w, `${level.id} x ${t.x}`).toBeGreaterThanOrEqual(0.4 - EPS);
            break;
          }
        }
      }
    }
    note('Télégraphie panneau (min.)', 'kevin', least);
    expect(least).toBeLessThan(Infinity);
  });

  it.todo('bosses warn ≥ 0.6 s: measured over whole duels by boss.test.js (referee)');
});

describe('feedback', () => {
  it('answers every action with an event on the same step', () => {
    for (const hero of HEROES) {
      const s = sim(room(16, [['S', 7, 3]]), hero);
      run(s, IDLE, 3);
      expect(has(run(s, input({ jump: true }), 1), 'jump'), hero).toBe(true);
      run(s, IDLE, 60);
      expect(has(run(s, input({ fire: true }), 1), 'throw'), hero).toBe(true);
      s.ammo = 0;
      run(s, IDLE, 1);
      expect(has(run(s, input({ fire: true }), 1), 'empty'), hero).toBe(true);
    }
    note('Entrée → retour', 'kevin', 'même pas');
  });

  // Measured in a browser on the production build (`?perf`), not here:
  // displayed latency (input → frame) ≤ 3 frames: e2e/perf.spec.js « draws a jump within
  // 3 frames of the key » (GP-8); stage loading hidden by the interlude: « goes from the
  // interlude to play without a loading screen longer than 0.2 s » (GP-7).
});
