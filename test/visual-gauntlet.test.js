import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { sha256 } from '../scripts/lib/world-visual-report.mjs';

const script = fileURLToPath(new URL('../scripts/prepare-visual-gauntlet.mjs', import.meta.url));
const names = ['forest', 'coast', 'street', 'snow'];
async function fixture(dir, arm) {
  await mkdir(dir);
  const source = { sourceSha: 'a'.repeat(40), sourceSnapshot: { frozen: true, sha256: 'b'.repeat(64) } };
  const shots = [];
  for (const [i, name] of names.entries()) {
    const create = { width: 8, height: 4, channels: 3, background: { r: arm, g: 40 * i, b: 0 } };
    const bytes = await sharp({ create }).withMetadata().png().toBuffer();
    await writeFile(join(dir, name + '.png'), bytes);
    shots.push({ name, pose: { x: i }, passed: true, assetIntegrity: { ready: true }, pngHash: sha256(bytes) });
  }
  const report = { passed: true, errors: { count: 0 }, requestedShots: names, shots, source, sourceAfterCapture: source,
    adapter: { backend: 'webgpu', fallback: false }, viewport: { width: 8, height: 4 }, deviceScaleFactor: 1 };
  await writeFile(join(dir, 'report.json'), JSON.stringify(report));
  return report;
}

test('blind ballots balance sides, strip metadata, preserve controls and reject pose drift or changed PNGs', async t => {
  const root = await mkdtemp(join(tmpdir(), 'visual-ballots-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const a = join(root, 'a'), b = join(root, 'b'), out = join(root, 'out');
  await fixture(a, 20);
  const report = await fixture(b, 200);
  const run = () => promisify(execFile)(process.execPath, [script, a, b, out]);
  await run();
  const { ballots } = JSON.parse(await readFile(join(out, 'PRIVATE.json')));
  assert.equal(Object.keys(ballots).length, 3);
  for (const [id, pairs] of Object.entries(ballots)) {
    const dir = join(out, id);
    assert.equal((await readdir(dir)).length, 12);
    assert.equal(pairs.filter(pair => pair.trial === 'main' && pair.sides === 'AB').length, 2);
    const reverse = pairs.find(pair => pair.trial === 'reverse');
    assert.equal(pairs.find(pair => pair.name === reverse.name && pair.trial === 'main').sides, [...reverse.sides].reverse().join(''));
    for (const [i, pair] of pairs.entries()) {
      const x = await readFile(join(dir, `${i + 1}-X.png`));
      const y = await readFile(join(dir, `${i + 1}-Y.png`));
      assert.equal(x.equals(y), pair.trial === 'same');
      assert.equal((await sharp(x).metadata()).exif, undefined);
      assert.equal((await sharp(x).raw().toBuffer())[0], pair.sides[0] === 'A' ? 20 : 200);
    }
  }
  await assert.rejects(run, /EEXIST/);
  report.shots[0].pose.x++;
  await writeFile(join(b, 'report.json'), JSON.stringify(report));
  await assert.rejects(run, /Mismatched pose/);
  await writeFile(join(b, 'forest.png'), 'invalid');
  await assert.rejects(run, /image digest/);
});
