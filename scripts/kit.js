// Targeting kit on the command line (IN-0): every proof as a command that replays in seconds.
//   node scripts/kit.js rooms  --stage=4
//   node scripts/kit.js deaths --stage=4 --hero=charline --runs=20 [--room=3] [--seed=1]
//                              [--reaction=0.12] [--jitter=2] [--nodes=200000] [--json]
//                              [--max-time=600] [--budget=150000] [--retries=8] [--max-wall=1200]
//   node scripts/kit.js witness --stage=0[,1…|all] [--hero=k] --runs=3 [deaths' options]
//   node scripts/kit.js curve  [--stage=0,1,2,3,4] [--runs=10] [--seed=1] [--reaction=0.2] [--jitter=4]
//   node scripts/kit.js curve  --values=0.8,0.05,1.3,0.65,6.17
//   node scripts/kit.js solve  --stage=0 --hero=kevin [--room=3] [--nodes=200000]
//   node scripts/kit.js boss   --stage=2 --phase=2 [--hero=k]
//   node scripts/kit.js link   --stage=4 --room=3 --hero=c [--boss=2] [--freeze] [--base=URL]
// Stages by index or id, heroes by name or letter (k, c), rooms counted from 0.
// `deaths` plays an imperfect bot (tests/kit/bot.js) and prints its deaths by room. Every run
// is bounded: `--max-time` seconds of game time, `--budget` search nodes, `--retries` failures
// at one spot (then it ends as a `loop`); `--max-wall` real seconds bound the whole command
// (runs not started by then are left out, and a run caught by it ends as `time`).
// `witness` plays the same runs and says, for every death, whether its cause was on screen
// (PC 16/9 and upright phone 9/19.5, the game's real camera) and warned 0.4 s before
// (tests/kit/witness.js): a table by stage and hero, and a direct link for each death that
// was not witnessed. `deaths --witness` adds the same columns to the deaths by room, and
// with `--json` every death in full (`witnessed`: room, cause, spot, both screens, link: ST-11).
// A fall into the void is judged on the rim left behind and the landing mark (ST-10); the
// « late » column counts those whose red cross came less than 0.4 s before the death.
// `deaths` marks a peak with ◆ (DF-13): over twice the mean and at least a death a run,
// on three runs or more.
// `curve` (DF-16) plays the story's stages (default: all of them) with the clumsy bot
// (tests/kit/index.js CLUMSY), both heroes, room by room, the duel left out, and prints
// the deaths per run of each with the faults of `curveFaults` (each stage ≥ 0.9 × the one
// before, ≤ 2.5 ×); stages measured apart (in parallel) are judged with `--values`.
// Both take `--slice` (play the plan room by room, `--slice-time=120` s per room, or twice
// the plan's time there when longer (a duel, QA-9): short
// searches of `--slice-nodes=60000` nodes, the roof in minutes, DF-11; `--progress` prints
// each stretch on stderr) and cache the solver's plan on disk
// (`--plan-cache=<dir>`, default the temporary folder; `--no-cache`).
import { devLink } from '../src/app/devlinks.js';
import { solve } from '../src/game/solver.js';
import { CAMPAIGN, LEVELS } from '../src/data/levels/index.js';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bot, playSlices, slicePlan, stageDeaths } from '../tests/kit/bot.js';
import { LEAD, witness } from '../tests/kit/witness.js';
import {
  CLUMSY,
  HERO_KEYS,
  curveFaults,
  deathsByRoom,
  loadStage,
  peakRooms,
  placeAt,
  roomsOf,
  setBossPhase,
  stageOf,
} from '../tests/kit/index.js';

const [command] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
/** @param {string} name */
const opt = (name) => {
  const a = process.argv.find((x) => x === `--${name}` || x.startsWith(`--${name}=`));
  return a === undefined ? undefined : a.includes('=') ? a.slice(name.length + 3) : 'true';
};
/** @param {string} name @param {number} fallback */
const num = (name, fallback) => {
  const v = opt(name);
  if (v === undefined) return fallback;
  if (!Number.isFinite(Number(v))) throw new Error(`--${name} needs a number`);
  return Number(v);
};
/** @param {string} text */
const out = (text) => process.stdout.write(`${text}\n`);

/** @param {string | undefined} v @returns {Array<'kevin'|'charline'>} */
const heroes = (v) =>
  v === undefined || v === 'both' || v === 'true'
    ? ['kevin', 'charline']
    : [
        HERO_KEYS[v] ??
          (() => {
            throw new Error(`no hero ${v}`);
          })(),
      ];

/**
 * A stage and hero, placed at `--room` when given.
 * @param {'kevin'|'charline'} hero @param {number | string} [stage] Default: `--stage`.
 */
const start = (hero, stage = opt('stage') ?? '0') => {
  const s = loadStage(stage, hero);
  const room = opt('room');
  if (room !== undefined) placeAt(s, Number(room));
  return s;
};
const pad = (/** @type {unknown} */ v, /** @type {number} */ n) => String(v).padEnd(n);

/**
 * One death the witness did not see, as a line (with the base of its direct link).
 * @param {import('../tests/kit/witness.js').Witnessed} r @param {string[]} rooms @param {string} base
 */
const deathLine = (r, rooms, base) =>
  `  room ${r.room} « ${rooms[r.room] ?? '?'} » t ${r.t} ${r.cause} at ` +
  `${r.at.x},${r.at.y} · pc ${r.seen.pc ? 'seen' : `UNSEEN ${r.ndc.pc.join(' ')}`} · ` +
  `portrait ${r.seen.portrait ? 'seen' : `UNSEEN ${r.ndc.portrait.join(' ')}`} · ` +
  `${r.warned === null ? 'no tell needed' : r.warned ? `warned ${r.lead} s` : `UNWARNED (${r.lead ?? 'no tell'} s)`}` +
  (r.mark === undefined || r.mark === null ? '' : ` · red cross ${r.mark} s`) +
  ` · ${base}${r.link}`;
/** A fall into the void whose red cross came, but late (ST-10). @param {import('../tests/kit/witness.js').Witnessed} r */
const lateMark = (r) => typeof r.mark === 'number' && r.mark > 0 && r.mark < LEAD - 1e-6;
/** @param {number} n @param {number} [d] */
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** Input bits, in the order of a plan file. */
const KEYS = /** @type {const} */ (['left', 'right', 'up', 'down', 'jump', 'fire']);

/**
 * The solver's plan for a stage and hero, from a disk cache when the same stage, hero,
 * budget and simulation code were solved before (DF-11: the roof's plan alone takes
 * minutes). `--plan-cache=<dir>` (default: the system's temporary folder), `--no-cache`.
 * The key hashes the level, the hero, `--room`, the budget and every file of `src/game`.
 * @param {number} index @param {'kevin'|'charline'} hero @param {number} nodes
 */
function planFor(index, hero, nodes) {
  const dir = opt('plan-cache') ?? join(tmpdir(), 'naorush-plans');
  const game = new URL('../src/game/', import.meta.url);
  const hash = createHash('sha1').update(JSON.stringify([LEVELS[index], hero, opt('room'), nodes]));
  for (const f of readdirSync(game).sort()) hash.update(f).update(readFileSync(new URL(f, game)));
  const file = join(dir, `${LEVELS[index].id}-${hero}-${hash.digest('hex').slice(0, 16)}.json`);
  if (!opt('no-cache'))
    try {
      /** @type {Array<[number, number]>} */
      const runs = JSON.parse(readFileSync(file, 'utf8'));
      const inputs = runs.flatMap(([bits, n]) => {
        const input = Object.fromEntries(KEYS.map((k, i) => [k, Boolean(bits & (1 << i))]));
        return Array.from(
          { length: n },
          () => /** @type {import('../src/game/sim.js').Input} */ (input),
        );
      });
      return { won: true, inputs, cached: true };
    } catch {
      // Not solved yet (or an unreadable file): solve it.
    }
  const plan = solve(start(hero, index), { maxNodes: nodes });
  if (plan.won && !opt('no-cache')) {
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
  }
  return { won: plan.won, inputs: plan.inputs, cached: false };
}

/**
 * `--runs` bot runs of a stage with a hero (seeds from `--seed`), from the solver's plan,
 * with the bot options of the command line; each followed by a witness when `watch`.
 * `--slice`: each run plays the plan room by room (tests/kit/bot.js `slicePlan`), every
 * stretch from where the plan enters its room, with `--slice-time` seconds of game time
 * (default 120): its searches only reach the next room (DF-11). Null when the solver finds
 * no way through.
 * @param {number} index @param {'kevin'|'charline'} hero @param {number} deadline
 * @param {boolean} watch
 */
function playRuns(index, hero, deadline, watch) {
  const level = LEVELS[index];
  const nodes = num('nodes', level.boss ? 500000 : 200000);
  const plan = planFor(index, hero, nodes);
  if (!plan.won) return null;
  const slices = opt('slice') ? slicePlan(start(hero, index), plan.inputs) : null;
  /** @type {import('../tests/kit/bot.js').BotRun[]} */
  const runs = [];
  /** @type {import('../tests/kit/witness.js').Witnessed[]} */
  const seen = [];
  const seed = num('seed', 1);
  const base = {
    reaction: num('reaction', 0.12),
    jitter: num('jitter', 2),
    maxNodes: nodes,
    searchBudget: num('budget', 150000),
    maxRetries: num('retries', 8),
    deadline,
  };
  for (let k = 0; k < num('runs', 10) && performance.now() < deadline; k++) {
    if (!slices) {
      const w = watch ? witness(level, { stage: index }) : null;
      runs.push(
        bot(start(hero, index), {
          ...base,
          seed: seed + k,
          maxTime: num('max-time', 600),
          plan: plan.inputs,
          onStep: w?.onStep,
        }),
      );
      if (w) seen.push(...w.deaths);
      continue;
    }
    // Room by room: one run is the sum of its stretches (cut by the deadline: `time`, RV-16).
    const sliced = playSlices(slices, {
      ...base,
      // A stretch's searches reach the next room only: a small budget each.
      maxNodes: num('slice-nodes', 60000),
      seed: seed + k * 1000,
      sliceTime: num('slice-time', 120),
      watch: watch ? () => witness(level, { stage: index }) : undefined,
      report: opt('progress')
        ? (sl, r, deaths, ms) =>
            process.stderr.write(
              `${level.id} ${hero} run ${k + 1} room ${sl.room}: ${r.status}, ` +
                `${deaths} deaths, ${r.explored} nodes, ${Math.round(ms)} ms\n`,
            )
        : undefined,
    });
    runs.push(sliced.run);
    seen.push(...sliced.seen);
  }
  return { runs, seen, cached: plan.cached };
}

/** Stages of `--stage`: one, a list (`0,2,4`) or `all`. */
const stagesOpt = () => {
  const v = opt('stage') ?? '0';
  return v === 'all' ? LEVELS.map((_, i) => i) : v.split(',').map((x) => stageOf(x).index);
};

const commands = {
  rooms() {
    const { index, level } = stageOf(opt('stage') ?? '0');
    out(`${index} ${level.id} · ${level.name} · ${level.rooms.length} rooms`);
    for (const r of roomsOf(index))
      out(`${pad(r.room, 3)} x ${pad(`${r.x0}..${r.x1}`, 9)} ${r.name}`);
  },

  solve() {
    for (const hero of heroes(opt('hero'))) {
      const t0 = performance.now();
      const r = solve(start(hero), { maxNodes: num('nodes', 200000) });
      out(
        `${hero}: ${r.won ? 'won' : 'NOT SOLVED'} · ${r.inputs.length} frames ` +
          `(${(r.inputs.length / 60).toFixed(1)} s) · ${r.explored} nodes · ` +
          `${Math.round(performance.now() - t0)} ms`,
      );
    }
  },

  deaths() {
    const { index, level } = stageOf(opt('stage') ?? '0');
    const runs = num('runs', 10);
    const seed = num('seed', 1);
    const deadline = performance.now() + num('max-wall', 1200) * 1000;
    const watch = Boolean(opt('witness'));
    /** @type {Record<string, unknown>} */
    const report = { stage: index, id: level.id, runs, seed, heroes: {} };
    for (const hero of heroes(opt('hero'))) {
      const t0 = performance.now();
      const set = playRuns(index, hero, deadline, watch);
      if (!set) {
        out(`${hero}: the solver finds no way through (raise --nodes)`);
        continue;
      }
      /** @type {import('../tests/kit/index.js').LogEntry[]} */
      const all = [];
      /** @type {Record<string, number>} */
      const outcomes = {};
      const played = set.runs.length;
      let won = 0;
      let time = 0;
      for (const r of set.runs) {
        all.push(...r.log);
        outcomes[r.status] = (outcomes[r.status] ?? 0) + 1;
        if (r.won) {
          won++;
          time += r.time;
        }
      }
      const byRoom = deathsByRoom(all);
      const total = [...byRoom.values()].reduce((n, r) => n + r.deaths, 0);
      const mean = total / level.rooms.length;
      const per = Math.max(1, played);
      // A peak (◆, DF-13): the kit's one rule, the one its test checks (RV-15).
      const peaks = new Set(
        peakRooms(
          level.rooms.map((_, room) => byRoom.get(room)?.deaths ?? 0),
          played,
        ),
      );
      /** @type {Array<Record<string, unknown>>} */
      const rows = level.rooms.map((name, room) => {
        const r = byRoom.get(room) ?? { deaths: 0, causes: {} };
        return {
          room,
          name,
          deaths: r.deaths,
          perRun: Math.round((r.deaths / per) * 100) / 100,
          vsMean: mean ? Math.round((r.deaths / mean) * 10) / 10 : 0,
          causes: r.causes,
          peak: peaks.has(room),
          ...(watch
            ? { unwitnessed: set.seen.filter((w) => w.room === room && !w.ok).length }
            : {}),
        };
      });
      // Where the runs that did not finish ended, by how they ended.
      const ended = all
        .filter((e) => e.type === 'loop' || e.type === 'stuck' || e.type === 'time')
        .map((e) => `${e.type} ${e.room}`);
      /** @type {Record<string, unknown>} */ (report.heroes)[hero] = {
        played,
        won,
        outcomes,
        meanTime: won ? Math.round((time / won) * 10) / 10 : null,
        deaths: total,
        deathsPerRun: Math.round((total / per) * 100) / 100,
        ended,
        rooms: rows,
        // Every death in full (ST-11): no second pass of `witness` for the details.
        ...(watch ? { witnessed: set.seen } : {}),
      };
      if (opt('json')) continue;
      out(
        `\n${level.id} · ${hero} · ${played} runs (seeds ${seed}..${seed + played - 1}) · ` +
          `${won}/${played} finished${won ? `, ${(time / won).toFixed(1)} s on average` : ''} · ` +
          `${total} deaths (${(total / per).toFixed(2)}/run) · ${Math.round(performance.now() - t0)} ms`,
      );
      if (played < runs) out(`--max-wall reached: ${runs - played} runs left out`);
      out(
        `outcomes: ${Object.entries(outcomes)
          .map(([k, n]) => `${k} ${n}`)
          .join(', ')}`,
      );
      if (ended.length) out(`ended in rooms: ${ended.join(', ')}`);
      const w = watch ? pad('unseen', 8) : '';
      out(
        `${pad('room', 5)}${pad('deaths', 8)}${pad('/run', 6)}${pad('×mean', 7)}${w}causes · name`,
      );
      for (const r of rows)
        out(
          `${pad(r.room, 5)}${pad(r.deaths, 8)}${pad(r.perRun, 6)}${pad(r.vsMean, 7)}` +
            (watch ? pad(r.unwitnessed, 8) : '') +
            `${Object.entries(/** @type {Record<string, number>} */ (r.causes))
              .map(([c, n]) => `${c} ${n}`)
              .join(', ')} · ${r.peak ? '◆ ' : ''}${r.name}`,
        );
      const base = opt('base') ?? 'http://localhost:5220/';
      for (const r of set.seen.filter((w) => !w.ok)) out(deathLine(r, level.rooms, base));
    }
    if (opt('json')) out(JSON.stringify(report, null, 1));
  },

  witness() {
    const base = opt('base') ?? 'http://localhost:5220/';
    const maxWall = num('max-wall', 1200) * 1000;
    /** @type {Array<Record<string, unknown>>} */
    const report = [];
    /** @type {string[]} */
    const table = [];
    for (const index of stagesOpt())
      for (const hero of heroes(opt('hero'))) {
        const level = LEVELS[index];
        const t0 = performance.now();
        const set = playRuns(index, hero, t0 + maxWall, true);
        if (!set) {
          out(`${level.id} · ${hero}: the solver finds no way through (raise --nodes)`);
          continue;
        }
        const rows = set.seen;
        const bad = rows.filter((r) => !r.ok);
        const count = (/** @type {(r: (typeof rows)[number]) => boolean} */ test) =>
          rows.filter(test).length;
        const line = {
          stage: index,
          id: level.id,
          hero,
          runs: set.runs.length,
          won: set.runs.filter((r) => r.won).length,
          deaths: rows.length,
          unseenPc: count((r) => !r.seen.pc),
          unseenPortrait: count((r) => !r.seen.portrait),
          unwarned: count((r) => r.warned === false),
          lateMark: count(lateMark),
          witnessed: rows.length ? round(1 - bad.length / rows.length) : 1,
          ms: Math.round(performance.now() - t0),
          unwitnessed: bad,
        };
        report.push(line);
        table.push(
          `${pad(`${index} ${level.id}`, 15)}${pad(hero, 10)}${pad(`${line.won}/${line.runs}`, 6)}` +
            `${pad(line.deaths, 8)}${pad(line.unseenPc, 6)}${pad(line.unseenPortrait, 10)}` +
            `${pad(line.unwarned, 10)}${pad(line.lateMark, 6)}` +
            `${pad(`${Math.round(line.witnessed * 100)} %`, 7)}` +
            `${round(line.ms / 1000, 0)} s`,
        );
        if (opt('json')) continue;
        out(
          `\n${level.id} · ${hero} · ${line.runs} runs · ${rows.length} deaths · ` +
            `${bad.length} not witnessed · ${round(line.ms / 1000, 1)} s`,
        );
        for (const r of bad) out(deathLine(r, level.rooms, base));
      }
    if (opt('json')) {
      out(JSON.stringify(report, null, 1));
      return;
    }
    out(
      `\n${pad('stage', 15)}${pad('hero', 10)}${pad('won', 6)}${pad('deaths', 8)}` +
        `${pad('pc', 6)}${pad('portrait', 10)}${pad('unwarned', 10)}${pad('late', 6)}${pad('ok', 7)}time`,
    );
    for (const l of table) out(l);
  },

  curve() {
    const values = opt('values');
    if (values !== undefined) {
      const curve = values.split(',').map(Number);
      const faults = curveFaults(curve);
      out(`curve ${curve.join(' · ')}: ${faults.length ? faults.join('; ') : 'progressive'}`);
      if (faults.length) process.exitCode = 1;
      return;
    }
    const stages =
      opt('stage') === undefined ? LEVELS.slice(0, CAMPAIGN).map((_, i) => i) : stagesOpt();
    const deadline = performance.now() + num('max-wall', 14400) * 1000;
    const o = {
      runs: num('runs', 10),
      seed: num('seed', 1),
      reaction: num('reaction', CLUMSY.reaction),
      jitter: num('jitter', CLUMSY.jitter),
      deadline,
    };
    /** @type {number[]} */
    const curve = [];
    for (const index of stages) {
      const level = LEVELS[index];
      const t0 = performance.now();
      let deaths = 0;
      let runs = 0;
      for (const hero of heroes(opt('hero'))) {
        const plan = planFor(index, hero, num('nodes', level.boss ? 500000 : 200000));
        if (!plan.won) throw new Error(`${level.id}, ${hero}: no way through (raise --nodes)`);
        const r = stageDeaths(level, start(hero, index), plan.inputs, o);
        deaths += r.deaths;
        runs += r.runs;
      }
      const per = deaths / Math.max(1, runs);
      curve.push(per);
      out(
        `${index} ${level.id}: ${round(per)} deaths/run (${deaths} in ${runs} runs, ` +
          `reaction ${o.reaction} s, jitter ${o.jitter}) · ${round((performance.now() - t0) / 1000, 0)} s`,
      );
    }
    const faults = curveFaults(
      curve,
      stages.map((i) => LEVELS[i].id),
    );
    out(
      `curve ${curve.map((v) => round(v)).join(' · ')}: ${faults.length ? faults.join('; ') : 'progressive'}`,
    );
  },

  boss() {
    const hero = heroes(opt('hero') ?? 'kevin')[0];
    const s = loadStage(opt('stage') ?? '0', hero);
    const events = setBossPhase(s, num('phase', 1));
    const b = s.things.find((t) => t.kind === 'boss');
    out(
      `${hero}: boss ${s.boss?.id} phase ${b?.phase} hp ${b?.hp} state ${b?.state} · ` +
        `hero x ${s.hero.x.toFixed(2)} y ${s.hero.y.toFixed(2)} · events ` +
        events.map((e) => e.type).join(', '),
    );
  },

  link() {
    const base = opt('base') ?? 'http://localhost:5220/';
    const room = opt('room');
    const boss = opt('boss');
    out(
      base +
        devLink({
          stage: stageOf(opt('stage') ?? '0').index,
          room: room === undefined ? undefined : Number(room),
          hero: opt('hero') === undefined ? undefined : heroes(opt('hero'))[0],
          boss: boss === undefined ? undefined : Number(boss),
          freeze: Boolean(opt('freeze')),
          assist: Boolean(opt('assist')),
        }),
    );
  },
};

const run = commands[/** @type {keyof typeof commands} */ (command)];
if (!run) {
  console.error(`usage: node scripts/kit.js <${Object.keys(commands).join('|')}> [--options]`);
  process.exit(2);
}
try {
  run();
} catch (e) {
  console.error(/** @type {Error} */ (e).message);
  process.exit(1);
}
