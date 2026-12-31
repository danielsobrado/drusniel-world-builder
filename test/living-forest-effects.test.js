import test from 'node:test';
import assert from 'node:assert/strict';
import { createStableChunkManifestBuilder } from '../src/editor/stylized/StableScatterManifest.js';
import { finalizeTreeManifest } from '../src/editor/stylized/TreeManifestFinalizer.js';
import { createTreeCompetition } from '../src/editor/stylized/forest/TreeCompetition.js';
import { ForestAtmosphere } from '../src/editor/stylized/forest/ForestAtmosphere.js';
import { paintDeposits, debrisGate } from '../src/editor/stylized/forest/LivingForest.js';
import { CROWN_SEED_ANGLE } from '../src/editor/stylized/forest/treeShapeCode.js';

const chunk = { chunkX: -1, chunkZ: 0 };
const competition = { radius: 12, wind: 0, lean: 0.05, asymmetry: 0.22 };
const tile = { west: -32, north: 0, span: 32, size: 2,
  data: Uint8Array.from(Array(4).fill([180, 0, 200, 0, 220, 128, 160, 100]).flat()) };

test('deposits respect stronger litter, other channels and steep ground', () => {
  const pixels = new Uint8Array(16).fill(21);
  pixels[2] = 190;
  paintDeposits(pixels, 2, tile, 0.5);
  assert.deepEqual([...pixels.slice(0, 8)], [21, 21, 190, 21, 21, 21, 80, 21]);
  const gate = slope => debrisGate(tile, { x: -14, z: -3 }, 'fallenLog', { slope },
    { slopeLimit: 0.3, deadwoodOpen: 0.12 });
  assert.equal(gate(0.5), 0);
  assert.ok(gate(0.1) > 0.5);
});

test('halo acceptance preserves selected trees, identifiers, anchors and root fits', () => {
  const options = { ...chunk, kind: 'tree', chunkSize: 8, tileSize: 4, perChunk: 25, maxAccepted: 15,
    tileIds: [6], tileAt: () => 6, heightAt: () => 1, prototypeCount: 1, minScale: 1, maxScale: 1,
    radiusForScale: () => 1, candidateEvaluator: () => ({ windSeed: 0.37, speciesId: 'oak' }) };
  const acceptedHalo = [];
  const control = createStableChunkManifestBuilder(options).step();
  const generated = createStableChunkManifestBuilder({ ...options, acceptedHalo }).step();
  assert.deepEqual(generated, control);
  assert.ok(acceptedHalo.length > generated.length && generated.length > 0);
  const store = { terrainView: { chunkWorldSize: 32 }, editStore: { plantedForChunk: () => [] },
    config: { trees: { forestFloor: { living: { competition } } } }, fitPlacement: p => ({ ...p, rootFit: { sink: -0.1 } }) };
  const iterator = finalizeTreeManifest(store, { acceptedHalo }, generated, -1, 0);
  let step;
  do { step = iterator.next(); } while (!step.done);
  assert.ok(step.value.some(p => p.crownYaw !== undefined));
  for (const [i, p] of step.value.entries()) {
    for (const key of ['stableId', 'x', 'z', 'height', 'radius', 'rotationY']) assert.equal(p[key], control[i][key]);
    assert.equal(p.rootFit.sink, -0.1);
  }
});

test('cross-border neighbour pushes crown into the gap and leaves planted trees alone', () => {
  const source = Object.freeze({ x: -1, z: -5, windSeed: 0.37, speciesId: 'oak' });
  const tree = { ...source, x: 1 };
  const grow = createTreeCompetition([source, tree], chunk, 32, competition);
  const result = grow(source);
  assert.ok(result.leanX < 0);
  assert.ok(Math.cos(source.windSeed * CROWN_SEED_ANGLE - result.crownYaw) < -0.99);
  const planted = { ...source, planted: true };
  assert.equal(grow(planted), planted);
  assert.equal(createTreeCompetition([source], chunk, 32, competition)(source), source);
});

test('air follows light gaps, resets indoors and on cuts, leaves storm shafts neutral', () => {
  const air = new ForestAtmosphere({ haze: 0.1, shafts: 0.2, pollen: 0.3, cutDistance: 20, responseSeconds: 1, heightFade: [4, 12] });
  const page = {};
  const view = { chunkWorldSize: 32, getCanonicalHeight: () => 0,
    slots: [{ page, pageRevision: 1, descriptor: { ...chunk, key: 'a' }, livingForest: { key: 'a', page, revision: 1, tile } }] };
  const point = { x: -10, z: -6 };
  air.update(view, point, 2, 0, 1, 0, false);
  assert.ok(air.haze > 1 && air.shafts > 1 && air.pollen > 0);
  air.update(view, point, 2, 1, 1, 0, true);
  assert.equal(air.shafts, 1);
  air.update(view, point, 2, 2, 1, 1, false);
  assert.equal(air.shafts, 1);
  assert.equal(air.pollen, 0);
  air.update(view, point, 2, 3, 1, 0, false);
  assert.ok(air.shafts > 1 && air.shafts < 1.2);
  air.update(view, { x: 50, z: 60 }, 2, 4, 1, 0, false);
  assert.equal(air.haze, 1);
  assert.equal(air.pollen, 0);
});
