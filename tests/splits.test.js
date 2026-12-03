import { beforeEach, describe, expect, it } from 'vitest';

/** In-memory localStorage, as the browser keeps it (raw strings). @type {Record<string, string>} */
let saved = {};
Object.assign(globalThis, {
  localStorage: {
    getItem: (/** @type {string} */ k) => saved[k] ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => (saved[k] = v),
  },
});

const {
  SPLITS_KEY,
  SplitRun,
  compare,
  isRecord,
  gapText,
  loadRecord,
  pointText,
  readRecord,
  roomAt,
  saveRecord,
  segments,
  splitKey,
  summary,
} = await import('../src/app/splits.js');
const { LEVELS, ROOM_W } = await import('../src/data/levels/index.js');
const { createSim, step } = await import('../src/game/sim.js');
const { HERO } = await import('../src/game/world.js');
const { solve } = await import('../src/game/solver.js');

beforeEach(() => {
  saved = {};
});

const parking = /** @type {import('../src/data/levels/index.js').Level} */ (
  LEVELS.find((l) => l.id === 'parking')
);

/**
 * Plays the solver's route through the parking as the game does: the HUD looks at the
 * hero once a frame (here every 4 steps), the results card reads the time at the end.
 */
function playParking() {
  const sim = createSim(parking, 'kevin');
  const result = solve(sim, { maxNodes: 200000 });
  expect(result.won).toBe(true);
  const replay = createSim(parking, 'kevin');
  const n = parking.rooms.length;
  const at = () => roomAt(replay.hero.x + HERO.w / 2, ROOM_W, n);
  const run = new SplitRun();
  run.reset(replay, splitKey('parking', 'kevin'), n, at(), 0, null);
  let frame = 0;
  for (const input of result.inputs) {
    step(replay, input);
    if (++frame % 4 === 0) run.enter(at(), replay.time);
  }
  expect(replay.won).toBe(true);
  return { run, finish: replay.time, n };
}

describe('Chronotime splits on a real stage', () => {
  it('splits sum to the finishing time, the record keeps only a faster run', () => {
    const { run, finish, n } = playParking();
    const times = segments(run.entries, n, finish);
    // The route crosses every room, left to right, each entered once.
    expect(times.every((t) => t > 0)).toBe(true);
    for (let r = 1; r < n; r++) expect(run.entries[r]).toBeGreaterThan(run.entries[r - 1]);
    expect(times.reduce((a, b) => a + b, 0)).toBeCloseTo(finish, 6);

    // First finish: saved. The same time or slower: the record stays. Faster: replaced.
    const key = run.key;
    expect(saveRecord(key, run.entries, finish)).toBe(true);
    const record = /** @type {Float64Array} */ (loadRecord(key, n));
    expect(record[n]).toBeCloseTo(finish, 3);
    expect(saveRecord(key, run.entries, finish)).toBe(false);
    expect(saveRecord(key, run.entries, finish + 2)).toBe(false);
    expect(loadRecord(key, n)?.[n]).toBeCloseTo(finish, 3);

    // A run one second slower from room 3 on: the gaps say so, room by room.
    const slower = new SplitRun();
    slower.reset({}, key, n, 0, 0, record);
    for (let r = 1; r < n; r++) slower.enter(r, run.entries[r] + (r >= 3 ? 1 : 0));
    expect(slower.gap(2)).toBeCloseTo(0, 3);
    expect(slower.gap(3)).toBeCloseTo(1, 3);
    expect(gapText(slower.gap(5))).toBe('+1,0 s');
    const c = compare(slower.entries, finish + 1, record, parking.rooms);
    expect(c.behind).toBe(1);
    expect(parking.rooms[c.worst]).toBe(parking.rooms[2]);
    expect(summary(c, parking.rooms)?.[0]).toBe(`À gagner : « ${parking.rooms[2]} » (+1,0 s)`);
    expect(saveRecord(key, slower.entries, finish + 1)).toBe(false);

    // Faster by half a second in the first room: a new record.
    const faster = new SplitRun();
    faster.reset({}, key, n, 0, 0, record);
    for (let r = 1; r < n; r++) faster.enter(r, run.entries[r] - 0.5);
    expect(faster.gap(1)).toBeCloseTo(-0.5, 3);
    expect(saveRecord(key, faster.entries, finish - 0.5)).toBe(true);
    expect(loadRecord(key, n)?.[1]).toBeCloseTo(run.entries[1] - 0.5, 3);
  }, 300_000);
});

describe('split run', () => {
  it('counts the first entry of a room only, going back and forth', () => {
    const run = new SplitRun();
    run.reset({}, 'k', 3, 0, 0, null);
    expect(run.enter(0, 1)).toBe(false);
    expect(run.enter(1, 2)).toBe(true);
    expect(run.enter(0, 3)).toBe(false);
    expect(run.enter(1, 4)).toBe(false);
    expect(run.enter(2, 5)).toBe(true);
    expect([...run.entries]).toEqual([0, 2, 5]);
    expect(Number.isNaN(run.gap(1))).toBe(true);
    const entries = run.entries;
    run.reset({}, 'k', 3, 0, 0, null);
    // A restart reuses the same buffer: nothing allocated per frame or per run.
    expect(run.entries).toBe(entries);
    expect(Number.isNaN(run.entries[1])).toBe(true);
  });

  it('formats like the rest of the game', () => {
    expect(gapText(-0.84)).toBe('−0,8 s');
    expect(pointText(72.46)).toBe('1:12,4');
    expect(splitKey('ts', 'charline', true)).toBe('ts:charline:sansfilet');
    expect(splitKey('ts', 'charline', true, '2026-12-01')).toBe('daily:2026-12-01');
    expect(roomAt(-3, 20, 4)).toBe(0);
    expect(roomAt(99, 20, 4)).toBe(3);
  });

  it('says when every room went faster', () => {
    const best = [0, 10, 20, 30];
    const c = compare([0, 9, 18], 27, best, ['A', 'B', 'C']);
    expect(summary(c, ['A', 'B', 'C'])).toEqual([
      '3 salles sur 3 plus rapides, sans exception !',
      true,
    ]);
    const mixed = compare([0, 9, 21], 30, best, ['A', 'B', 'C']);
    expect(summary(mixed, ['A', 'B', 'C'])).toEqual([
      '2 salles sur 3 plus rapides · à gagner : « B » (+2,0 s)',
      false,
    ]);
    expect(summary(compare([0, 9, 18], 27, null, ['A', 'B', 'C']), ['A', 'B', 'C'])).toBeNull();
  });
});

describe('saves (garde-fou 6)', () => {
  it('reads a save from before the splits: no record, nothing lost', () => {
    saved = {
      'naorush.best': JSON.stringify({ 'parking:kevin': 61.2 }),
      'naorush.medals': JSON.stringify({ 'parking:kevin': { tier: 'silver', star: false } }),
    };
    expect(loadRecord('parking:kevin', 11)).toBeNull();
    expect(saveRecord('parking:kevin', new Float64Array([0, 5, 9]), 14)).toBe(true);
    expect(JSON.parse(saved[SPLITS_KEY])).toEqual({ 'parking:kevin': [0, 5, 9, 14] });
    expect(JSON.parse(saved['naorush.best'])).toEqual({ 'parking:kevin': 61.2 });
  });

  it('compares a finish at the precision it is saved with', () => {
    const entries = new Float64Array([0, 5.0004, 9]);
    // 14.0006 s is saved as 14.001: the same run again is not a faster one.
    expect(saveRecord('k', entries, 14.0006)).toBe(true);
    expect(JSON.parse(saved[SPLITS_KEY]).k).toEqual([0, 5, 9, 14.001]);
    expect(saveRecord('k', entries, 14.0006)).toBe(false);
    expect(saveRecord('k', entries, 14.0009)).toBe(false);
    expect(saveRecord('k', entries, 13.9994)).toBe(true);
  });

  it('ignores damaged or outdated records, and keeps the others', () => {
    saved = {
      [SPLITS_KEY]: JSON.stringify({
        a: [0, 4, null, 12],
        rooms: [0, 4, 12],
        text: 'oops',
        bad: [0, 'x', 3, 9],
        zero: [0, 0, 0, 0],
      }),
    };
    expect([.../** @type {Float64Array} */ (loadRecord('a', 3))]).toEqual([0, 4, NaN, 12]);
    // Another room count (the map changed): a fresh start.
    expect(loadRecord('rooms', 3)).toBeNull();
    expect(loadRecord('text', 3)).toBeNull();
    expect(loadRecord('bad', 3)).toBeNull();
    expect(loadRecord('zero', 3)).toBeNull();
    expect(readRecord(null, 3)).toBeNull();
    // A damaged entry is replaced by the next finish; the good one stays.
    expect(saveRecord('bad', new Float64Array([0, 3, 6]), 9)).toBe(true);
    const all = JSON.parse(saved[SPLITS_KEY]);
    expect(all.bad).toEqual([0, 3, 6, 9]);
    expect(all.a).toEqual([0, 4, null, 12]);
    // The whole key unreadable: no record, and the next finish starts a new one.
    saved = { [SPLITS_KEY]: '{not json' };
    expect(loadRecord('a', 3)).toBeNull();
    expect(saveRecord('a', new Float64Array([0, 3, 6]), 9)).toBe(true);
  });
});

describe('splits and the best time (RV-5)', () => {
  it('reads older and damaged saves: the splits are the record unless a valid best time is faster', () => {
    const rec = /** @type {Float64Array} */ (readRecord([0, 10, 20, 30], 3));
    // A save from before the best times, or a damaged one: the splits are the record.
    for (const best of [undefined, null, 'vite', NaN, -1, 0, {}])
      expect(isRecord(rec, 3, best)).toBe(true);
    // The same run, its time rounded to the millisecond when saved.
    expect(isRecord(rec, 3, 29.9996)).toBe(true);
    expect(isRecord(rec, 3, 30)).toBe(true);
    expect(isRecord(rec, 3, 41)).toBe(true);
    // An older save's best run, faster than the splits kept since.
    expect(isRecord(rec, 3, 25)).toBe(false);
  });

  it('starts a run as the record unless told otherwise', () => {
    const run = new SplitRun();
    run.reset({}, 'k', 3, 0, 0, null);
    expect(run.record).toBe(true);
    run.reset({}, 'k', 3, 0, 0, null, false);
    expect(run.record).toBe(false);
  });

  it('words the summary after what it compares with', () => {
    const c = compare([0, 10, 20], 30, [0, 10, 20, 30], ['A', 'B', 'C']);
    expect(summary(c, ['A', 'B', 'C'])?.[0]).toBe('Au même rythme que ton record');
    expect(summary(c, ['A', 'B', 'C'], 'ta course de référence')?.[0]).toBe(
      'Au même rythme que ta course de référence',
    );
  });
});
