/** Reads the runs of one comparison and says pass, fail or "says nothing", by the limits of the long-run queue. */
const PASS = 'PASS', FAIL = 'FAIL', NOTHING = 'SAYS NOTHING', CHECK = 'CHECK', INFO = 'INFO';
const LEAST_NOISE = 0.01, FRAME_60 = 1000 / 60;
/** A laptop's processor halves its speed under load: runs this far from the others' speed are left out. */
const SPEED_SPREAD = 0.15;

const finite = (values) => values.filter(Number.isFinite);
export function median(values) {
  const sorted = finite(values).sort((a, b) => a - b), middle = sorted.length >> 1;
  return sorted.length ? (sorted[(sorted.length - 1) >> 1] + sorted[middle]) / 2 : NaN;
}
const range = (values) => (finite(values).length ? Math.max(...finite(values)) - Math.min(...finite(values)) : 0);
const ms = (value) => (Number.isFinite(value) ? `${value.toFixed(2)} ms` : 'no value');

/** A and B of one measure: their medians, the difference, and the larger spread within an arm, or 1 % where a few runs happen to agree. */
export function compare(runs, key) {
  const [a, b] = ['A', 'B'].map((arm) => runs.filter((run) => run.arm === arm).map((run) => run.measures[key]));
  const noise = Math.max(range(a), range(b), LEAST_NOISE * Math.abs(median(a)) || 0);
  return { a: median(a), b: median(b), change: median(b) - median(a), noise };
}
const slower = ({ change, noise }) => change > noise;
const say = (name, { a, b, change, noise }) => `${name} ${ms(a)} without, ${ms(b)} with (${change >= 0 ? '+' : ''}${ms(change)}, noise ${ms(noise)})`;

/** The runs that count: finished, and with the processor at the speed it had in the others. */
export function fairRuns(runs) {
  const good = runs.filter((run) => !run.bad && run.measures), usual = median(good.map((run) => run.speed));
  return good.filter(({ speed }) => !Number.isFinite(speed) || Math.abs(speed - usual) <= SPEED_SPREAD * usual);
}

/** Messages without what differs from run to run: addresses and numbers. */
const plain = (run) => [...new Set((run.messages ?? []).map((text) => text.replace(/\w+:\/\/\S+/g, 'an address').replace(/\d+/g, '#')))];

/** Faults that decide before any timing is read. */
function groundwork(job, runs) {
  const [a, b] = ['A', 'B'].map((arm) => runs.filter((run) => run.arm === arm));
  if (a.length < 2 || b.length < 2) return [NOTHING, `only ${a.length} and ${b.length} good runs`];
  const known = new Set(a.flatMap(plain)), fresh = plain(b[0]).filter((text) => !known.has(text) && b.every((run) => plain(run).includes(text)));
  if (fresh.length) return [FAIL, `browser errors only with it on: ${fresh[0].slice(0, 300)}`];
  const idle = (job.working ?? []).filter((key) => !(median(b.map((run) => run.measures[key] ?? 0)) > 0));
  return idle.length ? [NOTHING, `it was not at work: ${idle.join(', ')} stayed 0`] : null;
}

const JUDGES = {
  none: () => [INFO, 'warms up, not read'],
  holds60(job, runs) {
    const [p50, p95, gpu] = ['p50', 'p95', 'gpu50'].map((key) => median(runs.map((run) => run.measures[key])));
    return [p50 <= FRAME_60 ? PASS : CHECK, `frame p50 ${ms(p50)}, p95 ${ms(p95)}, GPU p50 ${ms(gpu)}; nothing to compare with`];
  },
  noReads(job, runs) {
    const audit = runs.at(-1)?.audit;
    if (!audit) return [NOTHING, 'no count in the report'];
    if (audit.verdict === 'no reads observed') return [PASS, 'nothing read back from the graphics card'];
    return audit.verdict === 'incomplete' ? [NOTHING, `could not watch ${audit.missing}`]
      : [FAIL, `${audit.readMaps} buffer reads, ${audit.timestampResolves} timing reads, ${audit.pixelReads} pixel reads`];
  },
  notSlower(job, runs) {
    const p50 = compare(runs, 'p50'), p95 = compare(runs, 'p95'), words = `${say('p50', p50)}; ${say('p95', p95)}`;
    return slower(p50) || slower(p95) ? [FAIL, `slower. ${words}`] : [PASS, `not slower. ${words}`];
  },
  /** What a change costs the graphics card, against its limit; without one, against the noise. */
  cost(job, runs) {
    const gpu = compare(runs, 'gpu50'), p95 = compare(runs, 'p95'), limit = job.limit ?? gpu.noise;
    const words = `${say('GPU p50', gpu)}; ${say('p95', p95)}`;
    if (!Number.isFinite(gpu.change)) return [NOTHING, 'no times from the graphics card'];
    if (job.trade && slower(gpu) && !slower(p95)) return [CHECK, `more work for the graphics card, without slower frames. ${words}`];
    if (gpu.change > limit) return slower(gpu) ? [FAIL, `over its limit of ${ms(limit)}. ${words}`] : [NOTHING, `over ${ms(limit)}, but the runs vary more than that. ${words}`];
    return slower(p95) ? [FAIL, `slower frames. ${words}`] : [PASS, `within ${ms(limit)}. ${words}`];
  },
  /** Houses that are ready sooner, without slower frames. */
  sooner(job, runs) {
    const ready = compare(runs, 'townStreetReadyP95Ms'), p95 = compare(runs, 'p95'), over = compare(runs, 'streamedDrawAtomicOverrunMs');
    const words = `${say('houses ready p95', ready)}; ${say('p95', p95)}; ${say('over budget', over)}`;
    if (!Number.isFinite(ready.change)) return [NOTHING, 'no house was waited for'];
    if (slower(p95) || slower(over)) return [FAIL, `slower frames. ${words}`];
    return ready.change < 0 && -ready.change > ready.noise ? [PASS, `sooner. ${words}`] : [CHECK, `no clear gain. ${words}`];
  },
};
const ONE_ARM = new Set(['none', 'noReads', 'holds60']);

/** @param {object} job a row of plan.mjs @param {object[]} all its runs so far @returns {[string, string]} the verdict and its reason */
export function judge(job, all) {
  if (!all.length) return ['NOT RUN', ''];
  const runs = fairRuns(all);
  if (!runs.length) return [NOTHING, `no good run: ${all[0].bad}`];
  return (ONE_ARM.has(job.judge) ? null : groundwork(job, runs)) ?? JUDGES[job.judge](job, runs);
}
