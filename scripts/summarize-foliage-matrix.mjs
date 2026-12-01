// Foliage sweep summary: per-site crown/understory regions (config/qa/foliage-regions),
// analyze-vegetation-lab per run, then relative change of P10/P50/P90 and saturation
// per variant across every run, with how many regions moved beyond 2x A/A noise.
// Usage: node scripts/summarize-foliage-matrix.mjs <matrixDir> <rows.json>
// Runs analyze-vegetation-lab per run with its site's regions, then tabulates crown deltas vs A/A noise.
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const [matrixDir, outFile] = process.argv.slice(2);
const KEYS = ['luminanceP10','luminanceP50','luminanceP90','meanSrgbSaturation','topMinusBottomLuminance','highlightClipFraction'];
const rows = [];
for (const run of readdirSync(matrixDir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)) {
  const site = run.replace(/-h[0-9_]+$/, '');
  const regions = path.join('config/qa/foliage-regions', site + '.yaml');
  const analysis = path.join(matrixDir, run, 'analysis-regions.json');
  if (!existsSync(analysis)) execFileSync(process.execPath, ['scripts/analyze-vegetation-lab.mjs', '--report', path.join(matrixDir, run, 'report.json'), '--regions', regions, '--out', analysis]);
  const a = JSON.parse(readFileSync(analysis, 'utf8'));
  for (const region of a.regions) for (const shot of region.shots) {
    if (shot.id.startsWith('baseline-repeat') || shot.id === 'restored') continue;
    const row = { run, region: region.id, variant: shot.id };
    for (const k of KEYS) { row[k] = shot.delta[k]; row[k + 'Noise'] = region.aaMaxAbsoluteDelta[k]; }
    row.baselineP10 = region.baseline.luminanceP10; row.p90base = region.baseline.luminanceP90; row.baselineP50 = region.baseline.luminanceP50; row.baselineSat = region.baseline.meanSrgbSaturation;
    rows.push(row);
  }
}
writeFileSync(outFile, JSON.stringify(rows, null, 1));
// Per-variant aggregate: mean relative change of P10 (shadows), P50, P90, saturation; count of regions where |delta| > 2x noise.
const by = {};
for (const r of rows) (by[r.variant] ??= []).push(r);
const f = v => (v >= 0 ? '+' : '') + (100 * v).toFixed(1) + '%';
console.log('variant'.padEnd(24), 'P10(shadow)', ' P50     ', ' P90     ', ' sat     ', ' clip(abs)', 'P90/P10', 'sig/regions');
for (const [variant, list] of Object.entries(by)) {
  const rel = k => list.reduce((s, r) => s + r[k] / Math.max(1e-4, k === 'meanSrgbSaturation' ? r.baselineSat : k === 'luminanceP10' ? r.baselineP10 : r.baselineP50), 0) / list.length;
  const sig = list.filter(r => ['luminanceP10','luminanceP50','luminanceP90','meanSrgbSaturation'].some(k => Math.abs(r[k]) > 2 * Math.max(r[k + 'Noise'], 1e-3))).length;
  console.log(variant.padEnd(24), f(rel('luminanceP10')).padStart(9), f(rel('luminanceP50')).padStart(9), f(rel('luminanceP90')).padStart(9), f(rel('meanSrgbSaturation')).padStart(9), (list.reduce((a,r)=>a+r.highlightClipFraction,0)/list.length*100).toFixed(3).padStart(9)+'%', (list.reduce((a,r)=>a+(r.p90base + r.luminanceP90) / Math.max(1e-4, r.baselineP10 + r.luminanceP10),0)/list.length).toFixed(2).padStart(7), `${sig}/${list.length}`);
}
