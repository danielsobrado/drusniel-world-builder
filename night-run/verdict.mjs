import { missingProof } from './proof.mjs';

/** Reads the runs of one comparison and says pass, fail or "says nothing", by the limits of the long-run queue. */
const finite = (values) => values.filter(Number.isFinite);
export function median(values) {
  const sorted = finite(values).sort((a, b) => a - b), middle = sorted.length >> 1;
  return sorted.length ? (sorted[sorted.length - 1 >> 1] + sorted[middle]) / 2 : NaN;
}
const range = (values) => (finite(values).length ? Math.max(...finite(values)) - Math.min(...finite(values)) : 0);
const ms = (value) => (Number.isFinite(value) ? `${value.toFixed(2)} ms` : 'no value');
const PASS = 'PASS', FAIL = 'FAIL', NOTHING = 'SAYS NOTHING', CHECK = 'CHECK', INFO = 'INFO';

const LEAST_NOISE = 0.01;
/** A and B of one measure: their medians, the difference, and the larger spread within an arm, or 1% where a few runs happen to agree. */
export function compare(runs, key) {
  const [a, b] = ['A', 'B'].map((arm) => runs.filter((run) => run.arm === arm).map((run) => run.measures[key]));
  const noise = Math.max(range(a), range(b), LEAST_NOISE * Math.abs(median(a)) || 0);
  return { a: median(a), b: median(b), change: median(b) - median(a), noise };
}
const slower = ({ change, noise }) => change > noise;
const say = (name, { a, b, change, noise }) => `${name} ${ms(a)} off, ${ms(b)} on (${change >= 0 ? '+' : ''}${ms(change)}, noise ${ms(noise)})`;

/** A browser that refuses the page its live link to the local server. It says nothing about the game. */
const LINK_REFUSED = /websocket|address space|local network/i;
/** Messages without what differs from run to run: addresses, tokens and numbers. */
const plain = (run) => [...new Set((run.messages ?? []).map((text) => text.replace(/\w+:\/\/\S+/g, 'an address').replace(/\d+/g, '#')))];
const faultsOf = (run) => plain(run).filter((text) => !LINK_REFUSED.test(text));
const crashed = (run) => run.code && !(run.code === 1 && run.messages?.length && !faultsOf(run).length);

/** Faults that decide before any timing is read. */
function groundwork(job, runs) {
  const [a, b] = ['A', 'B'].map((arm) => runs.filter((run) => run.arm === arm));
  if (a.length < 2 || b.length < 2) return [NOTHING, `only ${a.length} and ${b.length} good runs`];
  const known = new Set(a.flatMap(plain)), fresh = plain(b[0]).filter((text) => !known.has(text) && b.every((run) => plain(run).includes(text)));
  if (fresh.length) return [FAIL, `browser errors only with it on: ${fresh[0].slice(0, 300)}`];
  const idle = (job.working ?? []).filter((key) => !(median(b.map((run) => run.measures[key] ?? 0)) > 0));
  if (idle.length) return [NOTHING, `it was not at work: ${idle.join(', ')} stayed 0`];
  const fell = (job.zero ?? []).filter((key) => median(b.map((run) => run.measures[key] ?? 0)) > 0);
  if (fell.length) return [CHECK, `it fell back to the old way: ${fell.join(', ')} above 0`];
  return null;
}

const JUDGES = {
  works(job, runs) {
    const [run] = runs, { code, errors, measures = {} } = run, idle = (job.working ?? []).filter((key) => !(measures[key] > 0));
    if (crashed(run) || faultsOf(run).length) return [FAIL, `exit ${code}. ${errors ?? ''}`];
    if (job.gpu && !measures.gpu50) return [FAIL, 'no times from the graphics card'];
    return idle.length ? [CHECK, `ran, but these stayed 0: ${idle.join(', ')}`] : [PASS, 'this kind of run works'];
  },
  none: () => [INFO, 'for reading beside the others'],

  noReads(job, runs) {
    const audit = runs.at(-1)?.audit;
    if (!audit) return [NOTHING, 'no count in the report'];
    if (audit.verdict === 'no reads observed') return [PASS, 'nothing read back from the graphics card'];
    return audit.verdict === 'incomplete' ? [NOTHING, `could not watch ${audit.missing}`]
      : [FAIL, `${audit.readMaps} buffer reads, ${audit.timestampResolves} timing reads, ${audit.pixelReads} pixel reads`];
  },
  readsSeen(job, runs) {
    const audit = runs.at(-1)?.audit;
    return audit?.verdict === 'reads observed' ? [PASS, 'the count does see reads when there are some']
      : [NOTHING, 'the count saw no reads where there must be some, so the other three prove nothing'];
  },

  /** The whole set: a win has to beat the noise in both halves, and save work on the processor. */
  faster(job, runs) {
    const p95 = compare(runs, 'p95'), p50 = compare(runs, 'p50'), submit = compare(runs, 'submit95');
    const words = `${say('p50', p50)}; ${say('p95', p95)}; ${say('submission p95', submit)}`;
    if (slower(p50) || slower(p95)) return [FAIL, `slower. ${words}`];
    const halves = [runs.filter((run) => run.index < 4), runs.filter((run) => run.index >= 4)].map((half) => compare(half, 'p95'));
    const won = [p95, ...halves].every(({ change }) => -change > p95.noise) && (submit.change <= -0.15 * submit.a || submit.change <= -1);
    return won ? [PASS, `faster. ${words}`] : [CHECK, `not slower, but no proven gain. ${words}`];
  },
  notSlower(job, runs) {
    const p50 = compare(runs, 'p50'), p95 = compare(runs, 'p95'), p99 = compare(runs, 'p99'), late = compare(runs, 'latePipelines');
    const again = compare(runs, 'return50'), words = `${say('p50', p50)}; ${say('p95', p95)}${Number.isFinite(again.b) ? `; ${say('second visit p50', again)}` : ''}`;
    if (slower(p50) || slower(p95) || slower(again)) return [FAIL, `slower. ${words}`];
    if (slower(late)) return [CHECK, `more shaders compiled late (${late.a} to ${late.b}). ${words}`];
    return slower(p99) ? [CHECK, `only the slowest frames got worse: ${say('p99', p99)}. ${words}`] : [PASS, `not slower. ${words}`];
  },
  /** What a look costs the graphics card, against its limit; without one, against the noise. */
  cost(job, runs) {
    const gpu = compare(runs, 'gpu50'), p95 = compare(runs, 'p95'), late = compare(runs, 'latePipelines');
    const words = `${say('GPU p50', gpu)}; ${say('p95', p95)}`, limit = job.limit ?? gpu.noise;
    if (!Number.isFinite(gpu.change)) return [NOTHING, 'no times from the graphics card'];
    if (job.gain) return -gpu.change > gpu.noise && !slower(p95) ? [PASS, `lighter. ${words}`] : slower(gpu) || slower(p95) ? [FAIL, `dearer. ${words}`] : [CHECK, `no clear gain. ${words}`];
    if (job.trade && slower(gpu) && !slower(p95)) return [CHECK, `more work for the graphics card, without slower frames. ${words}`];
    if (gpu.change > limit) return gpu.change > gpu.noise ? [FAIL, `over its limit of ${ms(limit)}. ${words}`] : [NOTHING, `over ${ms(limit)}, but the runs vary more than that. ${words}`];
    if (slower(p95)) return [FAIL, `slower frames. ${words}`];
    return slower(late) ? [CHECK, `more shaders compiled late (${late.a} to ${late.b}). ${words}`] : [PASS, `within ${ms(limit)}. ${words}`];
  },

  secondVisit(job, runs) {
    const settle = compare(runs, 'settle'), visits = runs.filter((run) => run.arm === 'B');
    const read = median(visits.map(({ measures }) => measures.labCacheReadMs / measures.labCacheHits));
    const words = `settled in ${settle.a.toFixed(1)} s, then ${settle.b.toFixed(1)} s; ${ms(read)} a read`;
    if (!Number.isFinite(read)) return [NOTHING, `no mesh came from disk. ${words}`];
    return settle.change < 0 && read < 100 ? [PASS, words] : [FAIL, words];
  },
  writes(job, runs) {
    const p95 = compare(runs, 'p95'), hitches = compare(runs, 'hitches'), dropped = compare(runs, 'cacheDropped'), saved = compare(runs, 'cacheSaved');
    const words = `pages lost ${dropped.a} off, ${dropped.b} on; saved ${saved.a} off, ${saved.b} on; ${say('p95', p95)}`;
    if (slower(p95) || slower(hitches)) return [FAIL, `slower. ${words}`];
    return dropped.b === 0 && saved.b >= saved.a ? [PASS, words] : [CHECK, words];
  },
  reload(job, runs) {
    const [a, b] = ['A', 'B'].map((arm) => runs.find((run) => run.arm === arm && run.index >= 2)?.measures);
    if (!a || !b) return [NOTHING, 'a second visit is missing'];
    const words = `after a reload ${a.cacheHits} pages from disk off, ${b.cacheHits} on; ${ms(a.cacheGenerateMs)} of building off, ${ms(b.cacheGenerateMs)} on (one run each)`;
    return b.cacheHits > a.cacheHits && b.cacheGenerateMs < a.cacheGenerateMs ? [PASS, words] : [CHECK, words];
  },
  birds(job, runs) {
    const crash = runs.find((run) => (run.messages ?? []).some((text) => /UniformArrayNode/.test(text))), birds = Math.max(0, ...runs.map((run) => run.measures.distantBirdFlockSpawns ?? 0));
    if (crash) return [FAIL, `the crash came back: ${crash.errors}`];
    return runs.length >= 12 && birds > 0 ? [PASS, `12 runs without it, ${birds} flocks at most`] : [NOTHING, `${runs.length} good runs, ${birds} flocks`];
  },

  rooms(job, runs, read) {
    const report = read('report.json'), arms = Object.fromEntries((report?.arms ?? []).map((arm) => [arm.name, arm]));
    if (!arms.on || !arms.off) return [NOTHING, 'the report is missing or half done'];
    const lines = arms.on.rooms.map((room, index) => {
      const other = arms.off.rooms[index], change = room.walk?.gpu?.p95 - other?.walk?.gpu?.p95;
      const fault = !room.refined ? 'never refined' : change > 2 ? 'over 2 ms' : room.walk?.frame?.p50 > 1000 / 60 ? 'under 60 FPS' : '';
      return { fault, text: `${room.kind} GPU p95 ${change >= 0 ? '+' : ''}${ms(change)}, frame p50 ${ms(room.walk?.frame?.p50)}${fault && ` (${fault})`}` };
    });
    const errors = Object.keys(arms.on.errors?.byMessage ?? {}).filter((message) => !(message in (arms.off.errors?.byMessage ?? {})));
    const words = lines.map(({ text }) => text).join('; ');
    if (errors.length) return [FAIL, `errors only with the shadows: ${errors[0]}. ${words}`];
    return lines.length && !lines.some(({ fault }) => fault) ? [PASS, `${words}. Look at the pictures`] : [FAIL, words];
  },
  flicker(job, runs, read) {
    const scenes = read('report.json')?.scenes;
    if (!scenes?.length) return [NOTHING, 'no report'];
    const count = (kind) => scenes.filter((scene) => scene.faults?.some((fault) => fault.kind === kind)).length, broken = scenes.filter((scene) => scene.error).length;
    const found = ['zFighting', 'shimmer', 'popping', 'flicker'].map((kind) => `${kind} in ${count(kind)}`).join(', ');
    return [scenes.some((scene) => scene.faults?.length) ? CHECK : broken || scenes.length < job.scenes ? NOTHING : PASS, `${scenes.length} of ${job.scenes} scenes checked: ${found}; ${broken} could not be looked at. Open index.html there`];
  },
  pictures: () => [INFO, 'pictures for your eyes'],
};
const RUN_BY_SCRIPT = new Set(['rooms', 'flicker', 'pictures']), NO_GROUNDWORK = new Set(['none', 'works', 'noReads', 'readsSeen', 'birds', ...RUN_BY_SCRIPT]);

/**
 * @param {object} job a row of plan.mjs
 * @param {object[]} all its runs so far: { arm, index, measures, errors, audit, bad, code }
 * @param {{ read: (file: string) => any, pictures: () => string[] }} folder the job's own: a JSON file or null, and the names of its pictures
 * @returns {[string, string]} the verdict and its reason
 */
export function judge(job, all, folder = { read: () => null, pictures: () => [] }) {
  if (!all.length) return ['NOT RUN', ''];
  const runs = all.filter((run) => !run.bad);
  if (RUN_BY_SCRIPT.has(job.judge) && all[0].code && !folder.read('report.json')) return [NOTHING, `stopped with exit code ${all[0].code}; see its log`];
  if (!RUN_BY_SCRIPT.has(job.judge) && !runs.length) return [NOTHING, `no good run: ${all[0].bad}`];
  const missing = missingProof(job, folder);
  if (missing) return [FAIL, `it did not do its work: ${missing}; see its log`];
  const early = NO_GROUNDWORK.has(job.judge) ? null : groundwork(job, runs);
  return early ?? JUDGES[job.judge](job, runs, folder.read);
}
