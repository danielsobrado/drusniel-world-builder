// node scatter_move_summary.mjs <dir>: every run, the harness's verdict on it, and statistics over complete valid pairs.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const dir = process.argv[2];
const rows = readdirSync(dir).filter(f => /^p\d+-(base|growable)\.json$/.test(f)).sort().map(f => {
  const [, pair, arm] = f.match(/^p(\d+)-(\w+)/), r = JSON.parse(readFileSync(`${dir}/${f}`)), c = r.counters ?? {};
  const focus = r.capture.focus, valid = focus.passed === true && r.capture.browserErrors.count === 0 && r.summary.frameBufferComplete && r.scenario.settle?.settled === true;
  return { pair: +pair, arm, valid, focusPassed: focus.passed, nativeFocusEvents: focus.native.events, browserErrors: r.capture.browserErrors.count,
    settled: r.scenario.settle?.settled, ...r.summary.dt, avgFps: r.summary.avgFps, hitches: r.summary.hitchCount,
    growths: Object.fromEntries(Object.entries(c).filter(([k]) => /PoolGrowths$/.test(k))), dropForest: c.forestInstancesDroppedByCapacity ?? null, dropStylized: c.stylizedInstancesDroppedByCapacity ?? null,
    counts: Object.fromEntries(Object.entries(c).filter(([k]) => /Instances$/.test(k))) };
});
const complete = [...new Set(rows.map(r => r.pair))].filter(p => rows.filter(r => r.pair === p && r.valid).length === 2);
const stats = chosen => Object.fromEntries(['p50Ms', 'p95Ms', 'p99Ms', 'p999Ms', 'maxMs', 'meanMs', 'avgFps', 'hitches'].map(k => {
  const mean = arm => { const v = chosen.filter(r => r.arm === arm).map(r => r[k]); return v.reduce((a, b) => a + b, 0) / v.length; };
  const b = mean('base'), g = mean('growable');
  return [k, { base: +b.toFixed(3), growable: +g.toFixed(3), changePct: +((g / b - 1) * 100).toFixed(2) }];
}));
const pairDeltas = complete.map(p => { const of = arm => rows.find(r => r.pair === p && r.arm === arm);
  return { pair: p, ...Object.fromEntries(['p95Ms', 'p99Ms'].map(k => [k, +((of('growable')[k] / of('base')[k] - 1) * 100).toFixed(2)])) }; });
const result = { completeValidPairs: complete, pairDeltasPct: pairDeltas, pairedMeans: stats(rows.filter(r => complete.includes(r.pair))),
  allValidRunMeans: stats(rows.filter(r => r.valid)), identicalInstanceCounts: new Set(rows.map(r => JSON.stringify(r.counts))).size === 1, rows };
writeFileSync(`${dir}/summary.json`, JSON.stringify(result, null, 1));
for (const r of rows) console.log(r.pair, r.arm, 'valid', r.valid, 'focus', r.focusPassed, 'p95', r.p95Ms, 'p99', r.p99Ms, 'max', r.maxMs, 'fps', r.avgFps, 'hitch', r.hitches, 'drops', r.dropForest, r.dropStylized, 'grow', JSON.stringify(r.growths));
console.log(JSON.stringify({ ...result, rows: undefined }, null, 1));
