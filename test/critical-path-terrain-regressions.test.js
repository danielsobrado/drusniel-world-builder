import assert from 'node:assert/strict';
import test from 'node:test';
import { terrainSlotRegionalProfile, terrainRegionalFeatures, TERRAIN_FEATURES as F } from '../src/editor/materials/TerrainRegionalFeatures.js';
import { waterFieldHasCoverage } from '../src/editor/water/WaterField.js';
import { padSurfaceMaskByClamping, SURFACE_MASK_TEXTURE_PAD } from '../src/editor/world/SurfaceMaskTexture.js';
import { TerrainCommitQueue, terrainPageUploadBytes } from '../src/editor/world/TerrainCommitQueue.js';

test('terrain regional classification is reused until a page, revision, or config changes', () => {
  const page = { revision: 1, tiles: [3, 3], surfaceMaskPixels: new Uint8Array(8), waterFieldPixels: new Uint16Array(8) };
  const slot = { page };
  const config = { biomeLooks: { arid: { sand: [1], mineral: [2] }, glacier: { 5: 1 } } };
  const original = terrainSlotRegionalProfile(slot, config);
  assert.equal(original.features, 0);
  for (let frame = 0; frame < 60; frame++) assert.equal(terrainSlotRegionalProfile(slot, config), original);
  page.tiles[0] = 1;
  page.surfaceMaskPixels[1] = 20;
  page.waterFieldPixels[0] = 0x3c00;
  page.revision++;
  const edited = terrainSlotRegionalProfile(slot, config);
  assert.equal(edited.features, F.GRASS | F.ARID | F.WATER);
  assert.notEqual(edited, original);
  const replacement = { ...page, tiles: [5, 5] };
  slot.page = replacement;
  const next = terrainSlotRegionalProfile(slot, config);
  assert.equal(next.features, F.GRASS | F.GLACIER | F.WATER);
  // A commit explicitly invalidates even an in-place edit with an unchanged revision.
  replacement.tiles[0] = 1;
  slot.regionalProfile = null;
  assert.equal(terrainSlotRegionalProfile(slot, config).features, F.GRASS | F.GLACIER | F.ARID | F.WATER);
  const changedConfig = { biomeLooks: { arid: { sand: [], mineral: [] }, glacier: {} } };
  assert.equal(terrainSlotRegionalProfile(slot, changedConfig).features, F.GRASS | F.WATER);
});

test('cached terrain profiles match direct classification for deterministic wet and dry pages', () => {
  const config = { biomeLooks: { arid: { sand: [1, 2], mineral: [6] }, glacier: { 5: 1, 11: 0.5 } } };
  for (let seed = 0; seed < 100; seed++) {
    const page = { revision: seed, tiles: Uint8Array.from({ length: 64 }, (_, i) => (seed * 7 + i * (seed % 5 + 1)) % 13),
      surfaceMaskPixels: new Uint8Array(256), waterFieldPixels: seed % 3 === 0 ? null : new Uint16Array(256) };
    if (seed % 2) page.surfaceMaskPixels[5] = 20;
    if (page.waterFieldPixels && seed % 5 === 0) page.waterFieldPixels[12] = 1;
    page.hasAridEcotone = seed % 7 === 0;
    const wet = !page.waterFieldPixels || waterFieldHasCoverage(page.waterFieldPixels);
    const profile = terrainSlotRegionalProfile({ page }, config);
    assert.equal(profile.wet, wet);
    assert.equal(profile.features, terrainRegionalFeatures(page, config, wet));
  }
});

test('clamped padded surface masks copy complete RGBA rows and both edge texels exactly', () => {
  const pad = SURFACE_MASK_TEXTURE_PAD;
  for (const n of [1, 2, 8, 32, 64]) {
    const size = n + 2 * pad;
    const source = Uint8Array.from({ length: n * n * 4 }, (_, i) => (i * 13 + Math.floor(i / 11)) % 256);
    const target = new Uint8Array(size * size * 4);
    assert.equal(padSurfaceMaskByClamping(source, n, target), target);
    for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
      const sx = Math.max(0, Math.min(n - 1, x - pad));
      const sz = Math.max(0, Math.min(n - 1, z - pad));
      const from = (sz * n + sx) * 4, to = (z * size + x) * 4;
      assert.deepEqual(target.subarray(to, to + 4), source.subarray(from, from + 4));
    }
    assert.deepEqual(padSurfaceMaskByClamping(source, n), target);
  }
});

test('terrain upload admission accounts for the padded mask, even when generated during commit', () => {
  const slot = { slotIndex: 0, texturePixels: new Uint8Array(16), surfaceMaskTexturePixels: new Uint8Array(64),
    heightPixels: new Float32Array(9) };
  const page = { tilePixels: new Uint8Array(16), surfaceMaskPixels: new Uint8Array(16), heights: new Float32Array(9) };
  const queue = new TerrainCommitQueue({ now: () => 0 });
  queue.enqueue({ slot, page, priority: 0, enqueuedAt: 0 });
  assert.equal(terrainPageUploadBytes(slot, page), 116);
  assert.equal(queue.peekUploadBytes(), 116);
  let commits = 0;
  queue.flush(() => commits++, null, { canPublishUpload: bytes => bytes <= 100 });
  assert.equal(commits, 0);
  const result = queue.flush(() => commits++, null, { canPublishUpload: bytes => bytes <= 116 });
  assert.equal(commits, 1);
  assert.equal(result.uploadBytes, 116);
});

test('a lone queued terrain page is reprioritized before a competing page arrives', () => {
  const queue = new TerrainCommitQueue({ now: () => 0 });
  queue.enqueue({ slot: { slotIndex: 0 }, page: {}, priority: 0, enqueuedAt: 0 });
  assert.equal(queue.reprioritize(() => 30), 1);
  queue.enqueue({ slot: { slotIndex: 1 }, page: {}, priority: 10, enqueuedAt: 0 });
  const order = [];
  queue.drain(job => order.push(job.slot.slotIndex));
  assert.deepEqual(order, [1, 0]);
});
