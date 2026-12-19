import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { biomePoseKey, canopyPoseKey, openLookPoseCache } from '../scripts/lib/look-pose-cache.mjs';

test('searched look poses are saved, sorted, and read back by the next run', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'look-pose-cache-'));
  try {
    const file = path.join(dir, 'poses.json');
    const first = await openLookPoseCache(file);
    assert.equal(first.get(biomePoseKey('ilondar', 32)), null);
    first.set(canopyPoseKey('procedural', { tileId: 6, x: 10, z: -20 }), { x: 26, z: -20, patchCoverage: 0.8 });
    first.set(biomePoseKey('ilondar', 32), { x: 1, z: 2, groundYaw: 0.5 });
    assert.equal(await first.save(), true);
    assert.equal(await first.save(), false, 'nothing new to write');
    const stored = JSON.parse(await readFile(file, 'utf8'));
    assert.deepEqual(Object.keys(stored.poses), ['biome:ilondar:32', 'canopy:procedural:6:10:-20:0.75']);
    const second = await openLookPoseCache(file);
    assert.deepEqual(second.get('biome:ilondar:32'), { x: 1, z: 2, groundYaw: 0.5 });
    const off = await openLookPoseCache(file, { enabled: false });
    assert.equal(off.get('biome:ilondar:32'), null, '--no-pose-cache searches afresh');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
