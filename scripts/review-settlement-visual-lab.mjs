import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { captureFingerprint, sha256 } from './lib/settlement-lab-review.mjs';
import { evaluateSettlementLabGates } from '../src/editor/performance/qa/SettlementLabGates.js';

const { values: args } = parseArgs({ options: {
  report: { type: 'string' },
  reviewer: { type: 'string' },
  approve: { type: 'boolean', default: false },
} });
if (!args.report || !args.reviewer?.trim() || !args.approve) {
  throw new Error('After inspecting the full-size screenshots, supply --report, --reviewer and --approve.');
}
const reportPath = path.resolve(args.report);
const report = JSON.parse(await readFile(reportPath, 'utf8'));
if (report.releaseAcceptance !== true || report.captureFingerprint !== captureFingerprint(report)) {
  throw new Error('Invalid release capture fingerprint.');
}
for (const shot of report.shots ?? []) {
  if (!shot.captured || !/^[a-z0-9-]+$/i.test(shot.name) || !/^[a-f0-9]{64}$/.test(shot.imageSha256 ?? '')) {
    throw new Error('Missing or invalid screenshot evidence.');
  }
  const image = await readFile(path.join(path.dirname(reportPath), shot.name + '.png'));
  if (sha256(image) !== shot.imageSha256) throw new Error('Screenshot changed: ' + shot.name);
}
report.visualReview = {
  approved: true, reviewer: args.reviewer.trim(), fingerprint: report.captureFingerprint,
  reviewedAt: new Date().toISOString(),
};
report.gates = evaluateSettlementLabGates(report);
report.passed = report.gates.acceptancePassed;
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report.gates, null, 2));
if (!report.passed) process.exitCode = 1;
