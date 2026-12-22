#!/usr/bin/env node
/**
 * Vegetation response QA (docs/plans/vegetation/vegetation-lighting-and-motion-2026-12-18.md, V00/V10).
 *
 *   node scripts/run-vegetation-response-qa.mjs --validate-only
 *   node scripts/run-vegetation-response-qa.mjs --base URL --url URL --suite visual --arms V01,p0 --out DIR --machine ID
 *   node scripts/run-vegetation-response-qa.mjs --base URL --url URL [--release URL] --suite perf [--stage p0|all] --out DIR --machine ID
 *
 * --machine names an acceptance machine (config/qa/vegetation-response.yaml): every run must
 * record that machine's WebGPU adapter. A row is accepted only when every machine passes.
 *
 * --validate-only checks the checked-in manifest, the capture plan and synthetic reports; it
 * never starts a browser, server or renderer. Live suites drive the existing look and perf
 * runners, one child at a time, and exit nonzero on any missing output or failed check.
 * Live runs open headed windows: they wait in the long-run queue.
 */
import { parseVegetationResponseArgs } from './lib/vegetation-response/cli.mjs';
import { loadVegetationResponseManifest, validateVegetationResponseManifest } from './lib/vegetation-response/manifest.mjs';
import { planPerfRuns, planVisualCaptures } from './lib/vegetation-response/plan.mjs';
import { syntheticCaptureReport, syntheticNegativeReports, validateCaptureReport } from './lib/vegetation-response/report.mjs';
import { VEGETATION_RESPONSE_SELECTIONS } from '../src/editor/stylized/forest/vegetationResponseSelection.js';

const root = new URL('../', import.meta.url);

async function validateOnly() {
  const loaded = await loadVegetationResponseManifest(root);
  const manifest = validateVegetationResponseManifest(loaded);
  const arms = VEGETATION_RESPONSE_SELECTIONS.filter(arm => arm !== 'off');
  const result = { manifestJobs: manifest.jobs.length, captures: {}, syntheticReports: 0, negativeControls: 0 };
  for (const suite of ['visual', 'motion']) {
    const captures = planVisualCaptures(manifest, suite, arms);
    result.captures[suite] = captures.length;
    for (const capture of captures) {
      const problems = validateCaptureReport(syntheticCaptureReport(capture), { arm: capture.arm });
      if (problems.length) throw new Error(`Synthetic report ${capture.key} rejected: ${problems.join(', ')}.`);
      result.syntheticReports++;
      for (const [name, report] of Object.entries(syntheticNegativeReports(capture))) {
        if (validateCaptureReport(report, { arm: capture.arm }).length === 0) throw new Error(`Negative control ${name} passed for ${capture.key}.`);
        result.negativeControls++;
      }
    }
  }
  result.captures.perf = planPerfRuns(manifest, { release: 'http://127.0.0.1:5272' }).length;
  return result;
}

const options = parseVegetationResponseArgs(process.argv.slice(2));
if (options.validateOnly) {
  console.log(JSON.stringify({ status: 'VALID', ...(await validateOnly()) }, null, 2));
} else {
  const { runLiveSuite } = await import('./lib/vegetation-response/live.mjs');
  const loaded = await loadVegetationResponseManifest(root);
  const status = await runLiveSuite(validateVegetationResponseManifest(loaded), loaded.looks, options, root);
  process.exitCode = status === 'PASS' ? 0 : 1;
}
