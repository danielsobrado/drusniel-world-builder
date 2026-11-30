// node p4_summary.mjs <dir>: validity, memory, transition and first-return timing, and reclaim counters per variant.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const dir = process.argv[2], MiB = b => +(b / 2 ** 20).toFixed(1), mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const rows = readdirSync(dir).filter(f => /^r\d-(default|normal|low)\.json$/.test(f)).sort().map(f => {
  const [, round, variant] = f.match(/^r(\d)-(\w+)/), r = JSON.parse(readFileSync(`${dir}/${f}`)), c = r.cycleResults?.[0] ?? {}, p = r.phases ?? {};
  const k = c.after?.counters ?? {}, inside = c.inside?.counters ?? {}, n = key => k[`locationSurface.${key}`] ?? 0;
  const fr = p['c0:first-return'] ?? {}, after = p['c0:after'] ?? {};
  return { round: +round, variant, source: r.source?.slice(0, 8), valid: r.verdict?.passed === true, failures: r.verdict?.failures, failure: r.failure?.slice(0, 160) ?? null,
    focus: r.focus?.passed, errors: r.errors?.count, high: r.settings?.surfaceAdaptiveHighMiB, low: r.settings?.surfaceAdaptiveLowMiB, reclaim: r.settings?.surfaceReclamationEnabled,
    beforeMiB: MiB(c.before?.memory.total), insideMiB: MiB(c.inside?.memory.total), afterMiB: MiB(c.after?.memory.total), peakMiB: MiB(c.peakAccountedBytes),
    pressure: inside['locationSurface.adaptivePressure'] ?? null, evictions: n('evictions'), evictedMiB: MiB(n('evictedBytes')), restores: n('restores'), restoreFailures: n('restoreFailures'),
    pendingAfter: n('pendingBytes'), deferred: n('shadowEvictions') + n('atmosphereEvictions') + n('environmentEvictions') + n('postEvictions'),
    enterS: c.enterSeconds, exitS: c.exitSeconds, returnP95: fr.p95Ms, returnP99: fr.p99Ms, returnMax: fr.maxMs, returnOver33: fr.over33, afterP95: after.p95Ms, afterP99: after.p99Ms, afterMax: after.maxMs, afterOver33: after.over33 };
});
const variants = ['default', 'normal', 'low'], metrics = ['beforeMiB', 'insideMiB', 'afterMiB', 'peakMiB', 'evictedMiB', 'enterS', 'exitS', 'returnP95', 'returnP99', 'returnMax', 'returnOver33', 'afterP95', 'afterP99', 'afterMax', 'afterOver33'];
const means = Object.fromEntries(variants.map(v => [v, Object.fromEntries(metrics.map(m => [m, +mean(rows.filter(r => r.variant === v && r.valid).map(r => r[m])).toFixed(3)]))]));
writeFileSync(`${dir}/summary.json`, JSON.stringify({ rows, means }, null, 1));
for (const r of rows) console.log(r.round, r.variant.padEnd(7), 'valid', r.valid, r.failures?.join(';') || '', r.failure ?? '', 'err', r.errors, `${r.high}/${r.low}`, 'reclaim', r.reclaim, 'press', r.pressure, '| MiB', r.beforeMiB, r.insideMiB, r.afterMiB, 'peak', r.peakMiB, '| evict', r.evictions, r.evictedMiB, 'restored', r.restores, 'deferred', r.deferred, 'fail', r.restoreFailures, 'pending', r.pendingAfter, '| ret p95', r.returnP95?.toFixed(1), 'p99', r.returnP99?.toFixed(0), 'max', r.returnMax?.toFixed(0), '| after p95', r.afterP95?.toFixed(1), 'p99', r.afterP99?.toFixed(1), 'max', r.afterMax?.toFixed(0));
console.log('metric'.padEnd(14), variants.map(v => v.padStart(10)).join(''));
for (const m of metrics) console.log(m.padEnd(14), variants.map(v => String(means[v][m]).padStart(10)).join(''), ' low vs default', ((means.low[m] / means.default[m] - 1) * 100).toFixed(1) + '%');
