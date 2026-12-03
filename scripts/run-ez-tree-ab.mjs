import { parseArgs } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { compareLabImages } from './lib/vegetation-lab-diff.mjs';
import { fileHash } from './lib/world-visual-report.mjs';
import { compareCaptureIdentity, validatePreviewEvidence } from './lib/ez-tree/ab-identity.mjs';

const { values } = parseArgs({ options: {
  site: { type: 'string' }, poses: { type: 'string' }, pose: { type: 'string' },
  out: { type: 'string' }, hour: { type: 'string', default: '12' },
  control: { type: 'string', default: 'http://127.0.0.1:5184' },
  candidate: { type: 'string', default: 'http://127.0.0.1:5183' },
  sweep: { type: 'string', default: 'config/qa/ez-tree-ab.yaml' },
} });
if (!values.out || (values.site ? Boolean(values.poses || values.pose) : !values.poses || !values.pose)) {
  throw new Error('Required: --out <new directory> and --site <id> or --poses <manifest> --pose <id>.');
}
const out = resolve(values.out);
await mkdir(out, { recursive: false });
const report = { version: 1, exploratory: true, status: 'running', comparisons: [], mismatches: [] };

async function evidence(url) {
  const response = await fetch(new URL('/__ezTreeCandidate', url), { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('Preview evidence unavailable: ' + url);
  return response.json();
}

async function runLab(mode, url) {
  const target = join(out, mode);
  const poseArgs = values.site ? ['--site', values.site] : ['--poses', values.poses, '--pose', values.pose];
  const args = ['scripts/run-vegetation-visual-lab.mjs', '--url', url, '--out', target,
    '--sweep', values.sweep, '--hour', values.hour, ...poseArgs];
  await new Promise((done, reject) => {
    const child = spawn(process.execPath, args, { stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', (code, signal) => code === 0 ? done() : reject(new Error(`Lab ${mode} failed (${code ?? signal})`)));
  });
  const result = JSON.parse(await readFile(join(target, 'report.json'), 'utf8'));
  if (result.status !== 'captured' || !result.sourceStable || result.errors?.count) throw new Error('Lab did not finish cleanly: ' + mode);
  return result;
}

function shot(result, id) {
  const value = result.captures.find(s => s.id === id);
  if (!value?.state || !value.sha256) throw new Error('Missing capture: ' + id);
  return value;
}

try {
  report.control = await evidence(values.control);
  report.candidate = await evidence(values.candidate);
  validatePreviewEvidence(report.control, report.candidate);
  const control = await runLab('control', values.control);
  const candidate = await runLab('candidate', values.candidate);
  if (!isDeepStrictEqual(report.control, await evidence(values.control)) ||
      !isDeepStrictEqual(report.candidate, await evidence(values.candidate))) throw new Error('Preview configuration changed during capture.');
  if (control.source?.sourceSha !== candidate.source?.sourceSha || !control.source?.sourceSha ||
      control.poseManifestHash !== candidate.poseManifestHash || control.sweepHash !== candidate.sweepHash ||
      !isDeepStrictEqual(control.config, candidate.config) || !isDeepStrictEqual(control.adapter, candidate.adapter)) {
    throw new Error('Source, pose, sweep or GPU adapter mismatch.');
  }
  const combinations = [
    ['A', 'control', control, 'baseline'],
    ['B', 'candidate', candidate, 'baseline'],
    ['C', 'control', control, 'candidate-shading'],
    ['D', 'candidate', candidate, 'candidate-shading'],
  ];
  const captures = {};
  for (const [id, mode, result, captureId] of combinations) {
    const capture = shot(result, captureId);
    const file = join(out, mode, captureId + '.png');
    if (await fileHash(file) !== capture.sha256) throw new Error('Screenshot hash mismatch: ' + id);
    captures[id] = {capture, file};
    report.mismatches.push(...compareCaptureIdentity(captures.A.capture.state, capture.state).map(m => id + ': ' + m));
  }
  for (const [from, to] of [['A','B'], ['A','C'], ['B','D'], ['C','D'], ['A','D']]) {
    const difference = await compareLabImages(captures[from].file, captures[to].file, join(out, from + '-' + to + '-diff.png'));
    report.comparisons.push({from, to, ...difference});
  }
  report.sourceSha = control.source.sourceSha;
  report.status = report.mismatches.length ? 'inconclusive' : 'captured';
  report.note = 'Exploratory only. Pixel difference is not a visual quality score; matching placement IDs does not establish equal geometry transforms.';
  if (report.mismatches.length) process.exitCode = 1;
} catch (error) {
  report.status = 'failed';
  report.error = error.stack;
  process.exitCode = 1;
} finally {
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log('[ez-tree] A/B status: ' + report.status);
}
