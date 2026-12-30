import { randomBytes } from 'node:crypto';
import { mkdir, readFile, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import sharp from 'sharp';
import { sha256 } from './lib/world-visual-report.mjs';
import { visualSourceStayedFixed } from './lib/world-visual-source.mjs';

const [a, b, out] = process.argv.slice(2);
if (!a || !b || !out) throw new Error('Usage: node scripts/prepare-visual-gauntlet.mjs A B NEW_OUTPUT');
const seed = randomBytes(16).toString('hex');
const order = (items, label) => items.map(value => ({ value, rank: sha256(JSON.stringify([seed, label, value])) }))
  .sort((x, y) => x.rank.localeCompare(y.rank)).map(item => item.value);

async function load(dir) {
  const report = JSON.parse(await readFile(join(dir, 'report.json'), 'utf8'));
  const { source, sourceAfterCapture, requestedShots: names, adapter } = report;
  if (!report.passed || report.noGates || report.compareEdgeAir || report.errors?.count !== 0
    || adapter?.backend !== 'webgpu' || adapter.fallback || !source?.sourceSnapshot?.frozen
    || !source.sourceSnapshot.sha256 || !sourceAfterCapture || !visualSourceStayedFixed(source, sourceAfterCapture)) {
    throw new Error(`Expected a passing frozen hardware capture in ${dir}`);
  }
  if (names?.length !== 4 || new Set(names).size !== 4) throw new Error('Select four distinct shots with --only');
  const views = {};
  for (const name of names) {
    const shot = report.shots.find(item => item.name === name);
    if (!/^[a-z0-9][a-z0-9.-]*$/i.test(name) || !shot?.passed || !shot.pose || !shot.assetIntegrity?.ready) {
      throw new Error(`Invalid capture: ${name}`);
    }
    const bytes = await readFile(join(dir, name + '.png'));
    if (sha256(bytes) !== shot.pngHash) throw new Error(`Changed or missing image digest: ${name}`);
    const { data, info } = await sharp(bytes).png().toBuffer({ resolveWithObject: true });
    const size = [info.width, info.height];
    views[name] = { data, size, pose: shot.pose, biome: shot.actualBiomeId, hash: shot.pngHash };
  }
  return { views, adapter, viewport: report.viewport, scale: report.deviceScaleFactor,
    source: source.sourceSnapshot.sha256, query: report.captureQuery };
}

const arms = { A: await load(a), B: await load(b) };
const { A, B } = arms;
for (const key of ['adapter', 'viewport', 'scale']) {
  if (!isDeepStrictEqual(A[key], B[key])) throw new Error(`Mismatched ${key}`);
}
const names = Object.keys(A.views).sort();
for (const name of names) {
  const x = A.views[name], y = B.views[name];
  if (!y || !isDeepStrictEqual(x.size, y.size)) throw new Error(`Missing or mismatched canvas: ${name}`);
  if (x.biome !== y.biome || !isDeepStrictEqual(x.pose, y.pose)) throw new Error(`Mismatched pose: ${name}`);
}
if (names.every(name => A.views[name].data.equals(B.views[name].data))) throw new Error('All four views are identical');

await mkdir(out, { mode: 0o700 });
const key = { seed, reports: [a, b], arms: {}, ballots: {} };
for (const [arm, { views, source, query }] of Object.entries(arms)) {
  key.arms[arm] = { source, query, hashes: Object.fromEntries(names.map(name => [name, views[name].hash])) };
}
for (let critic = 1; critic <= 3; critic++) {
  const id = `critic-${critic}`;
  const dir = join(out, id);
  await mkdir(dir);
  const pairs = order(names, id).map((name, i) => ({ name, sides: i < 2 ? 'AB' : 'BA', trial: 'main' }));
  const [repeat, same] = order(pairs, id + '-checks');
  const ballot = order([...pairs, { ...repeat, sides: repeat.sides === 'AB' ? 'BA' : 'AB', trial: 'reverse' },
    { ...same, sides: same.sides[0].repeat(2), trial: 'same' }], id + '-order');
  key.ballots[id] = ballot;
  for (const [index, { name, sides }] of ballot.entries()) {
    for (const [side, arm] of [['X', sides[0]], ['Y', sides[1]]]) {
      const file = join(dir, `${index + 1}-${side}.png`);
      await writeFile(file, arms[arm].views[name].data, { flag: 'wx' });
      await utimes(file, 1, 1);
    }
  }
}
await writeFile(join(out, 'PRIVATE.json'), JSON.stringify(key, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
console.log('Three ballots prepared. Share only each individual critic directory.');
