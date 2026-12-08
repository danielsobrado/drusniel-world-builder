import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { compareHardwareBaseline } from './lib/world-partition-baseline.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [baselineFile, candidateFile, policyFile = path.join(root, 'scripts/fixtures/world-partition-regression.yaml'),
  outputFile = path.join(root, 'tmp/world-partition-regressions.json')] = process.argv.slice(2);
if (!baselineFile || !candidateFile) throw new Error('Usage: compare-world-partition-qa.mjs baseline.json candidate.json [policy.yaml] [out.json]');
const [baseline, candidate, policy] = await Promise.all([
  readFile(baselineFile, 'utf8').then(JSON.parse),
  readFile(candidateFile, 'utf8').then(JSON.parse),
  readFile(policyFile, 'utf8').then(yaml.load),
]);
const result = compareHardwareBaseline(baseline, candidate, policy);
await mkdir(path.dirname(path.resolve(outputFile)), { recursive: true });
await writeFile(outputFile, JSON.stringify({ baselineFile, candidateFile, policyFile, ...result }, null, 2));
console.log(`World Partition regression checks: ${result.checks.length}, failed: ${result.failed}, unverified: ${result.unverified}`);
if (!result.passed) process.exitCode = 1;
