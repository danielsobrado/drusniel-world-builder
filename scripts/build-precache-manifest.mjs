// Usage: node scripts/build-precache-manifest.mjs <perf-report.json>... [--min-uses 2] [--max 64] [--write]
// Prints the deferred draw families worth warming after boot; --write stores them as
// exploration.drawPreparation.warmFamilies (docs/guides/rendering/pipeline-precache-2026-12-07.md).
import { readFileSync, writeFileSync } from 'node:fs';
import { selectWarmFamilies, writeWarmFamilies } from './lib/precacheManifest.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index < 0 ? fallback : Number(args.splice(index, 2)[1]);
};
const minUses = option('--min-uses', 2), max = option('--max', 64);
const write = args.includes('--write');
const reports = args.filter(arg => arg !== '--write');
if (!reports.length || !Number.isInteger(minUses) || !Number.isInteger(max)) {
  console.error('Usage: node scripts/build-precache-manifest.mjs <perf-report.json>... [--min-uses 2] [--max 64] [--write]');
  process.exit(2);
}
const selected = selectWarmFamilies(reports.map(path => JSON.parse(readFileSync(path, 'utf8')).counters), { minUses, max });
for (const { family, uses } of selected) console.log(`${family}: ${uses}`);
if (!selected.length) console.log('(no family reached the threshold)');
if (write) {
  const path = 'config/exploration.yaml';
  writeFileSync(path, writeWarmFamilies(readFileSync(path, 'utf8'), selected.map(entry => entry.family)));
  console.log(`wrote ${selected.length} families to ${path}`);
}
