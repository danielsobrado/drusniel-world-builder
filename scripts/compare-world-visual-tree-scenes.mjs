import { parseArgs } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import sharp from 'sharp';

const POSITION_TOLERANCE = 0.05;
const ANGLE_TOLERANCE = 0.0001;
const SAFE_ID = /^[a-z0-9][a-z0-9_-]*$/i;
const hash = data => createHash('sha256').update(data).digest('hex');
const requireMatch = (condition, message) => { if (!condition) throw new Error(message); };

async function loadRun(dir) {
  const report = JSON.parse(await readFile(path.join(dir, 'report.json'), 'utf8'));
  requireMatch(report.passed && report.sourceStable && report.sourceSnapshot?.frozen, 'Accepted frozen-source capture required: ' + dir);
  requireMatch(report.poseManifest?.sha256 && Array.isArray(report.stills) && report.stills.length, 'Missing pose manifest or stills: ' + dir);
  const stills = new Map();
  for (const shot of report.stills) {
    requireMatch(SAFE_ID.test(shot.pose) && SAFE_ID.test(shot.light), 'Invalid shot identity.');
    const key = shot.pose + '-' + shot.light;
    requireMatch(!stills.has(key) && shot.path === 'stills/' + key + '.png', 'Duplicate or unexpected shot: ' + key);
    requireMatch(shot.state?.ready && shot.state.assetIntegrity?.ready && shot.state.clock?.paused, 'Unready shot: ' + key);
    const bytes = await readFile(path.join(dir, shot.path));
    requireMatch(hash(bytes) === shot.sha256, 'Screenshot hash mismatch: ' + key);
    stills.set(key, { shot, bytes });
  }
  return { report, stills };
}

function assertComparable(a, b, key) {
  const x = a.state, y = b.state;
  requireMatch(x.actualBiomeId === y.actualBiomeId && x.backend === y.backend && x.clock.hour === y.clock.hour, 'Environment mismatch: ' + key);
  requireMatch([x.canonical?.x, x.canonical?.z, x.cameraY, y.canonical?.x, y.canonical?.z, y.cameraY, x.fov, y.fov].every(Number.isFinite), 'Missing camera metadata: ' + key);
  requireMatch(Math.hypot(x.canonical.x - y.canonical.x, x.cameraY - y.cameraY, x.canonical.z - y.canonical.z) <= POSITION_TOLERANCE && Math.abs(x.fov - y.fov) <= ANGLE_TOLERANCE, 'Camera position or FOV mismatch: ' + key);
  requireMatch([x.quaternion, y.quaternion].every(q => Array.isArray(q) && q.length === 4 && q.every(Number.isFinite)), 'Missing camera orientation: ' + key);
  const sign = x.quaternion.reduce((sum, value, i) => sum + value * y.quaternion[i], 0) < 0 ? -1 : 1;
  requireMatch(x.quaternion.every((value, i) => Math.abs(value - sign * y.quaternion[i]) <= ANGLE_TOLERANCE), 'Camera orientation mismatch: ' + key);
  requireMatch(a.target?.stableId === b.target?.stableId && a.target?.speciesId === b.target?.speciesId, 'Manifest target mismatch: ' + key);
}

async function makeDiff(before, after, out, key) {
  const decode = bytes => sharp(bytes).flatten({ background: '#000000' }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const [a, b] = await Promise.all([decode(before), decode(after)]);
  const { width, height, channels } = a.info;
  requireMatch(width === b.info.width && height === b.info.height && channels === 3 && b.info.channels === 3, 'Image format mismatch: ' + key);
  const diff = Buffer.alloc(a.data.length);
  let sum = 0, changed = 0;
  for (let i = 0; i < diff.length; i += 3) {
    let peak = 0;
    for (let c = 0; c < 3; c++) {
      const delta = Math.abs(a.data[i+c] - b.data[i+c]);
      sum += delta; peak = Math.max(peak, delta);
      diff[i+c] = Math.min(255, delta * 4);
    }
    if (peak > 8) changed++;
  }
  const beforeName = key + '-before.png', afterName = key + '-after.png', diffName = key + '-diff.png';
  await Promise.all([
    writeFile(path.join(out, beforeName), before),
    writeFile(path.join(out, afterName), after),
    sharp(diff, { raw: { width, height, channels } }).png().toFile(path.join(out, diffName)),
  ]);
  return { key, before: beforeName, after: afterName, difference: diffName, width, height, meanAbsoluteRgb: sum / diff.length, changedPixelFraction: changed / (width * height) };
}

async function main() {
  const { values } = parseArgs({ options: { before: { type: 'string' }, after: { type: 'string' }, out: { type: 'string' } } });
  requireMatch(values.before && values.after && values.out, 'Usage: --before <run> --after <run> --out <comparison>');
  const [a, b] = await Promise.all([loadRun(values.before), loadRun(values.after)]);
  requireMatch(a.report.poseManifest.sha256 === b.report.poseManifest.sha256, 'Pose manifests differ.');
  requireMatch(a.stills.size === b.stills.size && [...a.stills.keys()].every(key => b.stills.has(key)), 'Capture selections differ.');
  for (const [key, before] of a.stills) assertComparable(before.shot, b.stills.get(key).shot, key);
  const out = path.resolve(values.out);
  await mkdir(out, { recursive: true });
  const pairs = [];
  for (const [key, before] of a.stills) pairs.push(await makeDiff(before.bytes, b.stills.get(key).bytes, out, key));
  const report = { schemaVersion: 1, before: a.report.sourceSha, after: b.report.sourceSha, poseManifest: a.report.poseManifest.sha256,
    interpretation: 'RGB difference is diagnostic only; wind and temporal effects may differ. No automatic visual pass.', pairs };
  await writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const rows = pairs.map(p => '<section><h2>' + p.key + '</h2><p>Mean RGB delta: ' + p.meanAbsoluteRgb.toFixed(2) + ' | Changed pixels: ' + (p.changedPixelFraction * 100).toFixed(2) + '%</p><div>' +
    [['Before',p.before],['After',p.after],['Difference (4x)',p.difference]].map(([label,file]) => '<figure><figcaption>' + label + '</figcaption><a href="' + file + '"><img loading="lazy" src="' + file + '"></a></figure>').join('') + '</div></section>').join('');
  await writeFile(path.join(out, 'index.html'), '<!doctype html><meta charset="utf-8"><title>Tree scene comparison</title><style>body{font:16px system-ui;background:#16191d;color:#eee;margin:24px}section{margin-bottom:32px}section div{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}figure{margin:0}img{width:100%;height:auto}figcaption{margin:8px 0}</style><h1>Tree scene comparison</h1><p>Diagnostic comparison only; wind and temporal effects may differ.</p>' + rows);
  console.log('Compared ' + pairs.length + ' screenshot pairs: ' + out);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
