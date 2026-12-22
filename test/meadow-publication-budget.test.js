import assert from 'node:assert/strict';
import test from 'node:test';
import { MeshBasicNodeMaterial, Scene } from 'three/webgpu';

import { MeadowTileLayer } from '../src/editor/stylized/meadow/MeadowTileLayer.js';
import { createMeadowTemplate } from '../src/editor/stylized/meadow/meadowGrassGeometry.js';

test('prepared LOD changes spread source uploads across frames and retain the previous grass', () => {
  const templates = {
    high: createMeadowTemplate({ detail: 3, count: 256, tileSize: 8 }),
    low: createMeadowTemplate({ detail: 2, count: 64, tileSize: 8 }),
  };
  const material = new MeshBasicNodeMaterial();
  const maxPublicationBytes = 256 * 14 * 4;
  const ground = { revision: 1, revisionAt: () => ground.revision,
    forTile: () => ({ revision: ground.revision, sample(x, z, rank, out) {
      Object.assign(out, { height: ground.revision - 1, strength: 1, shape: 0, path: 0 });
      return true;
    } }) };
  const layer = new MeadowTileLayer({ scene: new Scene(), name: 'publication', templates, material,
    tileSize: 8, reach: 24, ground, maxPublicationBytes,
    selectBand: nearest => nearest < 10 ** 2 ? 'high' : nearest < 24 ** 2 ? 'low' : null,
    selectPreparationBand: () => 'high' });
  const update = x => layer.update({ x, z: 0 }, { x: 0, z: 0 }, Infinity, 10);
  try {
    for (let i = 0; i < 100; i++) update(0);
    assert.equal(layer.getState().building, 0);
    const before = new Map([...layer.tiles.values()].map(tile => [tile, { buildId: tile.buildId, output: tile.output }]));
    layer.beginFrame(1);
    const scheduledUpdate = build => layer.update({ x: 8, z: 0 }, { x: 0, z: 0 }, Infinity, 10, null, build, 1);
    scheduledUpdate(false);
    assert.equal(layer.publicationBytes, 0, 'the layout-only pass leaves publication to scheduled work');
    scheduledUpdate(true);
    scheduledUpdate(false);
    scheduledUpdate(true);
    scheduledUpdate(true);
    const changed = [...layer.tiles.values()].filter(tile => tile.output && before.get(tile)?.buildId !== tile.buildId);
    const bytes = changed.reduce((sum, tile) => sum + tile.output.count * 14 * 4, 0);
    assert.ok(bytes <= maxPublicationBytes, `one frame published ${bytes} source bytes`);
    assert.ok(bytes > 0 || layer.batchBudget.used > 0,
      'retirement work may consume this frame, but the shared publication allowance must progress');
    const waiting = [...layer.tiles.values()].filter(tile => tile.band !== null && tile.builtBand !== tile.band);
    assert.ok(waiting.length > 0, 'ready transitions wait their turn');
    for (const tile of waiting) {
      if (before.get(tile)?.output) assert.equal(tile.output, before.get(tile).output, 'previous grass stays published');
    }
    for (let i = 0; i < 100; i++) update(8);
    assert.equal(layer.getState().building, 0);
    assert.equal(layer.getState().visibleMissing, 0);
    assert.equal(layer.getState().visibleCapacityLag, 0);
    // A completed ground rebuild that cannot publish yet must retain ownership
    // of the old buffer. Pool reuse must not overwrite still-visible grass.
    const old = new Map([...layer.tiles.values()].map(tile => [tile, tile.output]));
    ground.revision++;
    layer.maxPublicationBytes = 1; // Even a tile larger than the cap must progress.
    update(8);
    const refreshed = [...layer.tiles.values()].filter(tile => tile.output && tile.builtRevision === 2);
    assert.equal(refreshed.length, 1);
    for (const tile of layer.tiles.values()) {
      if (tile.output && tile.builtRevision !== 2) {
        assert.equal(tile.output, old.get(tile));
        for (let i = 0; i < tile.output.count; i++) assert.equal(tile.output.position[i * 4 + 1], 0);
      }
    }
    for (let i = 0; i < 100; i++) update(8);
    assert.equal(layer.getState().building, 0);
    for (const tile of layer.tiles.values()) {
      if (tile.band !== null) assert.equal(tile.builtRevision, 2);
    }
  } finally {
    layer.dispose(); material.dispose();
  }
});

test('one publication turn bounds repacking bursts and repeated preparation cannot renew it', () => {
  const template = createMeadowTemplate({ detail: 2, count: 64, tileSize: 8 });
  const material = new MeshBasicNodeMaterial();
  const layer = new MeadowTileLayer({ scene: new Scene(), name: 'turns', tileSize: 8,
    templates: { low: template }, material, reach: 24, maxPublicationsPerFrame: 1,
    selectBand: nearest => nearest < 24 ** 2 ? 'low' : null,
    ground: { revision: 1, revisionAt: () => 1, forTile: () => ({ revision: 1,
      sample: (_x, _z, _rank, out) => { Object.assign(out, { height: 2, strength: 1, shape: 0, path: 0 }); return true; } }) } });
  const update = frame => layer.update({ x: 0, z: 0 }, { x: 0, z: 0 }, Infinity, 1, null, true, frame);
  try {
    update(1); update(1); update(1);
    assert.equal(layer.buildSerial, 1, 'cached and completed jobs share the same frame turn');
    assert.ok(layer.getState().building > 0);
    for (let frame = 2; frame < 100; frame++) update(frame);
    assert.equal(layer.getState().building, 0);
    assert.equal(layer.getState().visibleMissing, 0);
    for (const tile of layer.tiles.values()) assert.equal(tile.output.count, 64, 'every requested stem eventually publishes');
  } finally { layer.dispose(); material.dispose(); template.dispose(); }
});

test('empty ground does not consume a GPU publication turn', () => {
  const template = createMeadowTemplate({ detail: 2, count: 16, tileSize: 8 });
  const material = new MeshBasicNodeMaterial();
  const layer = new MeadowTileLayer({ scene: new Scene(), name: 'empty', tileSize: 8,
    templates: { low: template }, material, reach: 24, maxPublicationsPerFrame: 1,
    selectBand: nearest => nearest < 24 ** 2 ? 'low' : null,
    ground: { revision: 1, revisionAt: () => 1, forTile: () => ({ revision: 1, sample: () => false }) } });
  try {
    layer.update({ x: 0, z: 0 }, { x: 0, z: 0 }, Infinity, 1, null, true, 1);
    assert.equal(layer.getState().building, 0);
    assert.ok(layer.buildSerial > 1);
    assert.equal(layer.publications, 0);
    assert.equal(layer.canPublish({ count: 0 }, { output: { count: 8 } }), true);
    layer.publications = 1;
    assert.equal(layer.canPublish({ count: 0 }, { output: { count: 8 } }), false,
      'retiring a live tile still requires its buffer update turn');
  } finally { layer.dispose(); material.dispose(); template.dispose(); }
});

test('a prepared tile republishes after leaving and reentering its drawable band', () => {
  const template = createMeadowTemplate({ detail: 2, count: 16, tileSize: 8 });
  const material = new MeshBasicNodeMaterial();
  const samples = new Map();
  const layer = new MeadowTileLayer({ scene: new Scene(), name: 'reactivation', tileSize: 8,
    templates: { cards: template }, material, reach: 24, maxPublicationsPerFrame: 1,
    selectBand: nearest => nearest > 10 ** 2 && nearest < 24 ** 2 ? 'cards' : null,
    selectPreparationBand: () => 'cards',
    ground: { revision: 1, revisionAt: () => 1, forTile: (x, z) => ({ revision: 1,
      sample: (_x, _z, _rank, out) => {
        const key = `${x}:${z}`; samples.set(key, (samples.get(key) ?? 0) + 1);
        Object.assign(out, { height: 2, strength: 1, shape: 0, path: 0 }); return true;
      } }) } });
  const update = (x, build = true) => layer.update({ x, z: 0 }, { x: 0, z: 0 }, Infinity, 1, null, build);
  try {
    for (let frame = 0; frame < 100; frame++) update(20);
    const tile = layer.tiles.get('0:0'), prepared = tile.prepared;
    assert.equal(tile.output.count, 16);
    const sampled = samples.get('4:4');
    for (let frame = 0; frame < 100; frame++) update(0);
    assert.equal(tile.band, null);
    assert.equal(tile.output, null);
    assert.equal(tile.prepared, prepared, 'the nondrawable band retains its prepared ranks');
    update(20, false);
    assert.equal(MeadowTileLayer.isStale(tile), true, 'matching band/revision cannot stand in for an absent output');
    for (let frame = 0; frame < 100; frame++) update(20);
    assert.equal(tile.output.count, 16);
    assert.equal(layer.batches.isPublished(tile), true);
    assert.equal(layer.getState().visibleMissing, 0);
    assert.equal(layer.getState().building, 0);
    assert.equal(samples.get('4:4'), sampled, 'reactivation reuses the exact prepared ranks');
  } finally { layer.dispose(); material.dispose(); template.dispose(); }
});

test('several small ready tiles share a frame within the byte allowance; a dense tile publishes alone', () => {
  const template = createMeadowTemplate({ detail: 2, count: 64, tileSize: 8 });
  const material = new MeshBasicNodeMaterial();
  const tileBytes = 64 * 14 * 4;
  const layer = new MeadowTileLayer({ scene: new Scene(), name: 'shared-frame', tileSize: 8,
    templates: { low: template }, material, reach: 24, maxPublicationsPerFrame: 4,
    maxPublicationBytes: tileBytes * 3,
    selectBand: nearest => nearest < 24 ** 2 ? 'low' : null,
    ground: { revision: 1, revisionAt: () => 1, forTile: () => ({ revision: 1,
      sample: (_x, _z, _rank, out) => { Object.assign(out, { height: 2, strength: 1, shape: 0, path: 0 }); return true; } }) } });
  try {
    layer.update({ x: 0, z: 0 }, { x: 0, z: 0 }, Infinity, 1, null, true, 1);
    assert.equal(layer.publications, 3, 'the byte allowance, not a one-tile turn, bounds the frame');
    assert.ok(layer.publicationBytes <= tileBytes * 3);
    layer.beginFrame(2);
    layer.maxPublicationBytes = tileBytes / 2;
    layer.update({ x: 0, z: 0 }, { x: 0, z: 0 }, Infinity, 1, null, true, 2);
    assert.equal(layer.publications, 1, 'one tile larger than the allowance still progresses, alone');
    for (let frame = 3; frame < 100; frame++) layer.update({ x: 0, z: 0 }, { x: 0, z: 0 }, Infinity, 1, null, true, frame);
    assert.equal(layer.getState().visibleMissing, 0);
    for (const tile of layer.tiles.values()) assert.equal(tile.output.count, 64);
  } finally { layer.dispose(); material.dispose(); template.dispose(); }
});

test('a boosted load publishes every ready tile the shared budget takes, and play keeps its count', () => {
  const published = warmup => {
    const templates = { high: createMeadowTemplate({ detail: 3, count: 16, tileSize: 8 }) };
    const material = new MeshBasicNodeMaterial();
    const layer = new MeadowTileLayer({ scene: new Scene(), name: 'loading', templates, material, tileSize: 8, reach: 40,
      ground: { revisionAt: () => 1, forTile: () => ({ revision: 1, sample(x, z, rank, out) {
        return Boolean(Object.assign(out, { height: 0, strength: 1, shape: 0, path: 0 })); } }) },
      maxPublicationBytes: 768 * 1024, maxPublicationsPerFrame: 4, selectBand: nearest => (nearest < 40 ** 2 ? 'high' : null) });
    layer.batchBudget.shared = { warmup, canPublish: () => true };
    try {
      layer.update({ x: 0, z: 0 }, { x: 0, z: 0 }, Infinity, 10);
      return layer.publications;
    } finally { layer.dispose(); material.dispose(); }
  };
  assert.equal(published(false), 4);
  assert.ok(published(true) > 40, 'the load is not held to four tiles a frame');
});
