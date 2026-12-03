import { describe, expect, it } from 'vitest';
import { devLink, installDevLinks, parseDevLink, spotIn } from '../src/app/devlinks.js';
import { LEVELS, ROOM_W } from '../src/data/levels/index.js';
import { PATTERNS } from '../src/game/boss.js';
import { step } from '../src/game/sim.js';
import { solve } from '../src/game/solver.js';
import { bot, rng, runsOf, slicePlan } from './kit/bot.js';
import {
  deathsByRoom,
  journal,
  loadStage,
  placeAt,
  play,
  restore,
  roomOf,
  roomsOf,
  setBossPhase,
  snapshot,
  stageOf,
} from './kit/index.js';
import { IDLE, fill, input, room, sim } from './mechanics-kit.js';

/** A few seconds of varied play, as a list of inputs. */
const SCRIPT = [
  ...Array.from({ length: 40 }, () => input({ right: true })),
  ...Array.from({ length: 20 }, () => input({ right: true, jump: true })),
  ...Array.from({ length: 40 }, () => input({ left: true })),
  ...Array.from({ length: 20 }, () => IDLE),
];

describe('targeting kit (IN-0)', () => {
  it('loads a real stage, places the hero in a room, snapshots and restores identically', () => {
    expect(stageOf('ts').index).toBe(2);
    expect(() => loadStage(99)).toThrow(RangeError);
    expect(loadStage('parking', 'c').heroId).toBe('charline');
    for (const [i, level] of LEVELS.entries()) {
      // Every room of every stage has a floor to drop a hero on.
      const s = loadStage(i, 'kevin');
      for (let r = 0; r < level.rooms.length; r++)
        expect(spotIn(s, r), `${level.id} room ${r}`).not.toBeNull();
      expect(roomsOf(i)).toHaveLength(level.rooms.length);
    }
    const s = loadStage(0, 'kevin');
    const at = placeAt(s, 3);
    expect(roomOf(at.x)).toBe(3);
    expect(s.hero).toMatchObject({ x: at.x, y: at.y, state: 'ground', vx: 0, vy: 0 });
    expect(s.checkpoint).toEqual(at);
    // A badge reader left behind counts as used: the doors are open.
    for (const [i, level] of LEVELS.entries()) {
      const t = loadStage(i);
      const reader = t.things.find((k) => k.kind === 'reader');
      const beyond = reader ? roomOf(reader.x) + 1 : level.rooms.length;
      if (beyond >= level.rooms.length) continue;
      expect(t.doorOpen).toBe(false);
      placeAt(t, beyond);
      expect(t.doorOpen, level.id).toBe(true);
      expect(reader?.state).toBe('on');
    }
    // Standing there a second hurts nobody and leaves the hero in the room.
    play(
      s,
      Array.from({ length: 60 }, () => IDLE),
    );
    expect(s.hero.state).toBe('ground');
    expect(roomOf(s.hero.x)).toBe(3);

    const snap = snapshot(s);
    play(s, SCRIPT);
    const after = structuredClone(s);
    expect(after.time).toBeGreaterThan(snap.time);
    const same = restore(s, snap);
    expect(same).toBe(s);
    expect(s).toEqual(snap);
    play(s, SCRIPT);
    expect(s).toEqual(after);
    // The snapshot itself never moved.
    expect(snap.time).toBeLessThan(after.time);
    expect(() => placeAt(s, 99)).toThrow(RangeError);
  });

  it('sets a boss to a phase', () => {
    const bossStages = LEVELS.map((l, i) => ({ l, i })).filter(({ l }) => l.boss);
    expect(bossStages.length).toBeGreaterThan(0);
    for (const { l, i } of bossStages) {
      const boss = /** @type {NonNullable<typeof l.boss>} */ (l.boss);
      const last = PATTERNS[boss.id].phases.length + 1;
      for (let phase = 1; phase <= last; phase++)
        for (const hero of /** @type {const} */ (['kevin', 'charline'])) {
          const s = loadStage(i, hero);
          const events = setBossPhase(s, phase);
          const b = s.things.find((t) => t.kind === 'boss');
          expect(s.bossActive, `${l.id} ${phase}`).toBe(true);
          expect(b?.phase).toBe(phase);
          expect(events.some((e) => e.type === 'bossStart')).toBe(true);
          expect(events.filter((e) => e.type === 'bossPhase')).toHaveLength(phase - 1);
          expect(s.hero.x).toBeGreaterThan(boss.arena[0]);
          // The fight goes on from there: the hero (safe here) stays in the arena.
          s.assist = true;
          play(
            s,
            Array.from({ length: 120 }, () => IDLE),
          );
          expect(s.hero.x).toBeGreaterThan(boss.arena[0]);
          expect(b?.hp).toBeGreaterThan(0);
        }
      expect(() => setBossPhase(loadStage(i), last + 1)).toThrow(RangeError);
    }
    expect(() => setBossPhase(loadStage(0), 1)).toThrow(/no boss/);
  });

  it('journals deaths and hits with their room and cause', () => {
    // Walk right into live cables: a death in room 0, by cables.
    const s = sim(room(16, fill('^', 6, 9, 2, 2)));
    const log = play(
      s,
      Array.from({ length: 120 }, () => input({ right: true })),
    );
    const deaths = log.entries.filter((e) => e.type === 'death');
    expect(deaths).toHaveLength(1);
    expect(deaths[0]).toMatchObject({ room: 0, cause: 'cables' });
    expect(log.entries[0]).toMatchObject({ type: 'room', room: 0 });
    expect(deathsByRoom(log.entries).get(0)).toEqual({ deaths: 1, causes: { cables: 1 } });
    // Rooms entered are journaled as the hero crosses them.
    const wide = sim(room(ROOM_W * 2 + 4));
    const walk = journal();
    for (let i = 0; i < 600 && wide.hero.x < ROOM_W + 2; i++) {
      step(wide, input({ right: true }));
      walk.note(wide);
    }
    expect(walk.entries.filter((e) => e.type === 'room').map((e) => e.room)).toEqual([0, 1]);
  });

  it('reads and writes direct links', () => {
    expect(parseDevLink('')).toBeNull();
    expect(parseDevLink('?gallery')).toBeNull();
    expect(parseDevLink('?stage=4&room=3&hero=c&boss=2&freeze=1')).toEqual({
      stage: 4,
      room: 3,
      hero: 'charline',
      boss: 2,
      freeze: true,
      assist: false,
    });
    expect(parseDevLink('?stage=1&hero=kevin&freeze=0&assist')).toMatchObject({
      stage: 1,
      room: undefined,
      hero: 'kevin',
      freeze: false,
      assist: true,
    });
    const link = { stage: 2, room: 5, hero: /** @type {const} */ ('kevin'), freeze: true };
    expect(devLink(link)).toBe('?stage=2&room=5&hero=k&freeze=1');
    expect(parseDevLink(devLink(link))).toMatchObject(link);
  });

  it('link names the stage being played', () => {
    // RV-10: the menu (Play, Continue, Next) starts stages without the hook's `stage`.
    let started = -1;
    const nao = /** @type {any} */ ({
      sim: loadStage(3, 'kevin'),
      screen: 'play',
      input: { state: () => IDLE },
      camera: { snap: () => {} },
      stage: (/** @type {number} */ i) => {
        started = i;
      },
      setHero: () => {},
      onEvent: () => {},
      dev: { hold: false },
    });
    installDevLinks(nao, '');
    nao.stageIndex = 3;
    expect(nao.link()).toBe('?stage=3&room=0&hero=k&freeze=1');
    placeAt(nao.sim, 2);
    expect(nao.link()).toBe('?stage=3&room=2&hero=k&freeze=1');
    // Without the game's own index, the stage last started through the hook.
    delete nao.stageIndex;
    nao.stage(5);
    expect(started).toBe(5);
    expect(nao.link()).toBe('?stage=5&room=2&hero=k&freeze=1');
  });

  it('bot finishes the parking with both heroes and logs its deaths', () => {
    const r = rng(7);
    const a = [r(), r(), r()];
    const r2 = rng(7);
    expect([r2(), r2(), r2()]).toEqual(a);
    expect(runsOf([IDLE, IDLE, input({ jump: true }), IDLE])).toEqual([
      { input: IDLE, n: 2 },
      { input: input({ jump: true }), n: 1 },
      { input: IDLE, n: 1 },
    ]);
    for (const hero of /** @type {const} */ (['kevin', 'charline'])) {
      const plan = solve(loadStage(0, hero), { maxNodes: 200000 });
      expect(plan.won).toBe(true);
      // DF-11: the plan cut room by room; each stretch's inputs reach its end from its start.
      const slices = slicePlan(loadStage(0, hero), plan.inputs);
      expect(slices.length).toBeGreaterThan(3);
      expect(slices.reduce((n, sl) => n + sl.inputs.length, 0)).toBe(plan.inputs.length);
      for (const [i, sl] of slices.entries()) {
        if (i) expect(sl.room).toBeGreaterThan(slices[i - 1].room);
        const t = structuredClone(sl.start);
        for (const k of sl.inputs) step(t, k);
        expect(sl.goal.done(t), `${hero} room ${sl.room}`).toBe(true);
      }
      // A stretch played by the bot ends at its goal, not at the exit.
      const mid = slices[2];
      const part = bot(structuredClone(mid.start), { plan: mid.inputs, goal: mid.goal, seed: 3 });
      expect(part.won).toBe(true);
      // Without reaction time or jitter, the bot is the solver: no death.
      const perfect = bot(loadStage(0, hero), { plan: plan.inputs, reaction: 0, jitter: 0 });
      expect(perfect).toMatchObject({ won: true, deaths: 0, repairs: 0 });
      // An imperfect run finishes too, every death on the journal with a room and a cause.
      const o = { plan: plan.inputs, seed: 2, reaction: 0.05, jitter: 1, maxTime: 400 };
      const run = bot(loadStage(0, hero), o);
      expect(run.won, hero).toBe(true);
      expect(run.time).toBeGreaterThan(perfect.time);
      const deaths = run.log.filter((e) => e.type === 'death');
      expect(deaths).toHaveLength(run.deaths);
      for (const d of deaths) {
        expect(d.room).toBeGreaterThanOrEqual(0);
        expect(d.cause).toBeTruthy();
      }
      expect(run.log.some((e) => e.type === 'win')).toBe(true);
      // Same seed, same run.
      if (hero === 'charline') expect(bot(loadStage(0, hero), o).log).toEqual(run.log);
    }
  });

  it('the bot finishes or reports a loop within 120 s (Intercontrat, Kévin, seed 1)', () => {
    // QA-2: by the lifts over the cables of room 4, the bot used to patch its old plan
    // onto lifts out of phase and die there for ever (seed 3 here: 51 deaths at x ≈ 86 in
    // 120 s, still going). The stretch from room 3 to room 5 keeps the searches short.
    const stage = stageOf('intercontrat').index;
    const gx = 5 * ROOM_W;
    const goal = {
      x: gx,
      y: 3,
      done: (/** @type {import('../src/game/sim.js').Sim} */ t) =>
        t.hero.x >= gx && t.hero.state === 'ground',
    };
    for (const seed of [1, 3]) {
      const s = loadStage(stage, 'kevin');
      placeAt(s, 3);
      const t0 = s.time;
      const o = { seed, goal, maxTime: 120, maxNodes: 20000, searchBudget: 25000, maxRetries: 6 };
      const run = bot(s, o);
      expect(['won', 'loop'], `seed ${seed}: ${run.status}`).toContain(run.status);
      expect(run.won).toBe(run.status === 'won');
      expect(run.time - t0).toBeLessThanOrEqual(120);
      expect(run.explored).toBeLessThanOrEqual(25000);
      // However it ended, it never died more than its retries allow at one spot.
      /** @type {Record<string, number>} */
      const spots = {};
      for (const d of run.log.filter((e) => e.type === 'death')) {
        const k = `${Math.round(d.x)},${Math.round(d.y)}`;
        spots[k] = (spots[k] ?? 0) + 1;
      }
      expect(Math.max(0, ...Object.values(spots)), `seed ${seed}`).toBeLessThanOrEqual(7);
      if (!run.won) expect(run.log.at(-1)?.type).toBe('loop');
    }
    // Game time runs out as its own status, apart from a loop or a dead end.
    const short = bot(loadStage(stage, 'kevin'), { goal, maxTime: 2, plan: [] });
    expect(short.status).toBe('stuck');
    const s = loadStage(stage, 'kevin');
    placeAt(s, 3);
    const late = bot(s, { seed: 1, goal, maxTime: 1, maxNodes: 20000 });
    expect(late).toMatchObject({ won: false, status: 'time' });
    expect(late.log.at(-1)?.type).toBe('time');
  });

  it('replans a duel from its middle with the boss stages’ budget (QA-9, Julien phase 2)', () => {
    // `deaths --slice` used to end every T&S run `stuck 9`: off its plan in the duel, the
    // bot searched with a stretch's small budget and toward the stretch's goal, a measure
    // blind to the boss's hearts. Here, from the middle of the fight with no plan, the
    // stretch's budget (20 000 nodes) used to find nothing; ≈ 25 s a hero.
    const stage = stageOf('ts').index;
    for (const hero of /** @type {const} */ (['kevin', 'charline'])) {
      const s = loadStage(stage, hero);
      setBossPhase(s, 2);
      const exit = s.things.find((t) => t.kind === 'exit');
      const goal = {
        x: exit?.x ?? 0,
        y: exit?.y ?? 0,
        done: (/** @type {import('../src/game/sim.js').Sim} */ t) => t.won,
      };
      const o = { goal, seed: 1, reaction: 0, jitter: 0, maxNodes: 20000, searchBudget: 20000 };
      const run = bot(s, { ...o, maxTime: 120 });
      expect(run.status, hero).toBe('won');
    }
  }, 180_000);
});
