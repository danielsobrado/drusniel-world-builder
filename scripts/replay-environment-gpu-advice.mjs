import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { EnvironmentalGpuAdvice } from '../src/editor/performance/qa/EnvironmentalGpuAdvice.js';

function main() {
  const [reportPath, settingsPath] = process.argv.slice(2);
  if (!reportPath || !settingsPath) throw new Error('Usage: node scripts/replay-environment-gpu-advice.mjs <qa-report.json> <policy.yaml>');
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  const settings = yaml.load(readFileSync(settingsPath, 'utf8'));
  const gpu = report.gpuRender;
  if (gpu?.supported !== true || gpu.error || gpu.compute?.supported !== true || !Array.isArray(gpu.compute.frames)) {
    throw new Error('Report does not contain usable compute timestamp evidence.');
  }
  if (!Array.isArray(settings?.eligible)) throw new Error('Policy must explicitly list eligible review workloads.');
  const policy = new EnvironmentalGpuAdvice(settings);
  const observations = gpu.compute.frames.map(sample => ({
    frame: sample.frame, generation: sample.generation, timestamp: sample.timestamp,
    ...policy.observe(sample, { now: sample.timestamp, eligible: settings.eligible }),
  }));
  console.log(JSON.stringify({ diagnosticOnly: true, source: reportPath,
    settings, observations }, null, 2));
}

try { main(); } catch (error) {
  console.error(`[environment-gpu-advice] ${error.message}`);
  process.exitCode = 1;
}
