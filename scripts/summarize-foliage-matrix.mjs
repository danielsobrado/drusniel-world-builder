import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from './lib/world-visual-report.mjs';
import { visualSourceStayedFixed } from './lib/world-visual-source.mjs';
import { foliageSummaryRows, aggregateFoliageRows } from './lib/foliage-matrix-summary.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const [matrixDir, outFile] = process.argv.slice(2);
const ID = /^[a-z0-9][a-z0-9_-]*-h[0-9_]+$/;
const percent = value => value === null ? 'n/a' : (value * 100).toFixed(2) + '%';

function main() {
  if (!matrixDir || !outFile) throw new Error('Usage: node scripts/summarize-foliage-matrix.mjs <matrixDir> <new-summary.json>');
  const directory = path.resolve(matrixDir);
  const matrixBytes = readFileSync(path.join(directory, 'matrix.json'));
  const matrix = JSON.parse(matrixBytes);
  if (matrix.status !== 'captured' || !matrix.source?.sourceSnapshot?.frozen ||
      !Array.isArray(matrix.runs) || !matrix.runs.length) throw new Error('A completed frozen-source matrix is required.');
  const scratch = mkdtempSync(path.join(tmpdir(), 'foliage-summary-'));
  const rows = [], inputs = [], ids = new Set();
  let sweepHash, variantIds;
  try {
    for (const job of matrix.runs) {
      if (job.status !== 'captured' || !ID.test(job.id) || ids.has(job.id)) throw new Error('Invalid matrix run: ' + job.id);
      ids.add(job.id);
      const reportFile = path.join(directory, job.id, 'report.json');
      const reportBytes = readFileSync(reportFile), report = JSON.parse(reportBytes);
      if (!visualSourceStayedFixed(matrix.source, report.source) || report.config?.lighting?.hour !== job.hour ||
          report.site?.expectedBiome !== job.expectedBiome) throw new Error('Run identity mismatch: ' + job.id);
      const variants = report.captures.filter(shot => shot.id !== 'baseline' && shot.id !== 'restored' &&
        !shot.id.startsWith('baseline-repeat-')).map(shot => shot.id);
      sweepHash ??= report.sweepHash;
      variantIds ??= variants;
      if (!sweepHash || report.sweepHash !== sweepHash || JSON.stringify(variants) !== JSON.stringify(variantIds)) {
        throw new Error('Mixed sweeps: ' + job.id);
      }
      const site = job.id.replace(/-h[0-9_]+$/, '');
      const regions = path.join(ROOT, 'config/qa/foliage-regions', site + '.yaml');
      const regionBytes = readFileSync(regions);
      const analysisFile = path.join(scratch, job.id + '.json');
      execFileSync(process.execPath, [path.join(ROOT, 'scripts/analyze-vegetation-lab.mjs'),
        '--report', reportFile, '--regions', regions, '--out', analysisFile], { cwd: ROOT, stdio: 'inherit' });
      const analysis = JSON.parse(readFileSync(analysisFile, 'utf8'));
      if (analysis.reportSha256 !== sha256(reportBytes) ||
          sha256(readFileSync(regions)) !== sha256(regionBytes)) throw new Error('Analysis input changed: ' + job.id);
      rows.push(...foliageSummaryRows(job.id, analysis));
      inputs.push({ run: job.id, reportSha256: analysis.reportSha256, regionsSha256: sha256(regionBytes) });
    }
    const aggregate = aggregateFoliageRows(rows);
    if (!aggregate.length || aggregate.some(item => item.regionCount !== aggregate[0].regionCount)) throw new Error('Incomplete region coverage.');
    writeFileSync(path.resolve(outFile), JSON.stringify({ schemaVersion: 2, exploratory: true,
      source: matrix.source, matrixSha256: sha256(matrixBytes), sweepHash, inputs, rows, aggregate }, null, 2) + '\n', { flag: 'wx' });
    for (const item of aggregate) {
      console.log(item.variant, 'P10', percent(item.relative.luminanceP10.mean),
        'P50', percent(item.relative.luminanceP50.mean), 'P90', percent(item.relative.luminanceP90.mean),
        'saturation', percent(item.relative.meanSrgbSaturation.mean),
        'highlight clipping', percent(item.highlightClip.absolute),
        'moved', item.movedRegions + '/' + item.regionCount);
    }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}
try { main(); } catch (error) { console.error(error.stack); process.exitCode = 1; }
