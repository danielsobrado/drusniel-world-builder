import { readFile, writeFile } from 'node:fs/promises';
import yaml from 'js-yaml';
import { createWorldGenerator } from '../src/editor/world/WorldGeneratorFactory.js';
import { auditMorphologyPlayability } from '../src/editor/world/mountains/MorphologyPlayabilityAudit.js';

async function main() {
  const [input, output, ...args] = process.argv.slice(2);
  if (!input || !output || args.some((arg) => arg !== '--strict')) {
    throw new Error('Usage: node scripts/audit-mountain-playability.mjs <prepared-world.json> <report.json> [--strict]');
  }
  const settings = yaml.load(await readFile(new URL('../config/mountain-playability-qa.yaml', import.meta.url), 'utf8'));
  const document = JSON.parse(await readFile(input, 'utf8'));
  const generator = createWorldGenerator(document.world.generator, document.world.baseTerrain);
  const report = auditMorphologyPlayability(generator, settings);
  await writeFile(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.info(JSON.stringify({ verdict: report.verdict, issues: report.issueCount, incomplete: report.incomplete,
    roads: report.roads, rivers: report.rivers, settlements: report.settlements }, null, 2));
  if (args.includes('--strict') && report.verdict !== 'PASS_SAMPLED_SCOPE') process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
