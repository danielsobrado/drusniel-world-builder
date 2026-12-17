import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, PerspectiveCamera, Scene } from 'three/webgpu';
import { HlodClusterCodec } from '../src/cache/HlodClusterCodec.js';
import { buildRegion } from '../src/editor/stylized/hlod/RegionalGeometry.js';
import { RegionalBuilds, regionKey } from '../src/editor/stylized/hlod/RegionalBuilds.js';
import { regionalMaterial, stageRegion, selectRegion } from '../src/editor/stylized/hlod/RegionalBatch.js';
import { sampleBackdrop, regionalSamples } from '../src/editor/stylized/hlod/RegionalSamples.js';
import { RegionalHlodView, regionalTargets } from '../src/editor/stylized/hlod/RegionalHlodView.js';
import { drainSteps } from '../src/editor/stylized/hlod/SlicedHlodBuilds.js';

const options = { regionMeters: 2048, samplesPerSide: 4, outerMeters: 12000, horizonFadeMeters: 1000,
  residentLimit: 12, minPixels: 0.8, forestThreshold: 0.3, cliffSlope: 0.4, sliceMs: 2 };
const origin = { x: 5120, z: 1024 };
const config = { options, evaluationHz: 20, settlements: { enabled: true }, canopy: { enabled: true },
  geology: { enabled: true }, hysteresisRatio: 0.15 };
const field = { entriesNear: () => [{ entry: { settlement: { id: 12, cellX: 2560, cellZ: -512,
  population: 12, citadel: true, walls: true } } }] };

function backdrop() {
  const spokes = 16, radii = [1, 4200, 9600, 16000], count = spokes * radii.length;
  const positions = [], normals = [];
  for (const r of radii) for (let i = 0; i < spokes; i++) {
    const x = r*Math.cos(i*2*Math.PI/spokes), z = r*Math.sin(i*2*Math.PI/spokes);
    positions.push(x, 100 + x/300 + z/50, z);
    normals.push(0, 1, 0);
  }
  return { angularResolution: spokes, radii, positions, normals, builtOriginX: 0, builtOriginZ: 0,
    colors: new Float32Array(count*3).fill(0.3), biomes: new Float32Array(count).fill(6),
    forest: new Float32Array(count).fill(0.8), snow: new Float32Array(count),
    generator: { settlementField: field }, worldStore: { tileSize: 2 }, mesh: { visible: true }, geometry: { attributes: { position: { version: 1 } } } };
}

function job() {
  const samples = drainSteps(regionalSamples(backdrop(), field, { origin }, options, config));
  return { clusterId: 'hlod:regional:L3:2:0', origin, samples };
}

function sources() {
  const layer = { enabled: true, maxRadiusMeters: 3000, clusterMeters: 512, clusters: new Map() };
  return { towns: { enabled: true, preparation: { field: () => field },
    skyline: { towns: new Map(), maxRadiusMeters: 3200 } }, rocks: layer, canopy: layer, hysteresis: 0.15 };
}

test('published polar grid interpolation matches both triangles, negative Z and wrap', () => {
  const view = backdrop();
  for (const [x,z] of [[4200, 0], [5120, 1024], [8500, -50], [-3200, 4400], [-4900, -30]]) {
    const actual = sampleBackdrop(view, x, z);
    assert.ok(Math.abs(actual.y - (100 + x/300 + z/50)) < 1e-6);
  }
  assert.equal(sampleBackdrop(view, 0, 0), null);
  view.biomes.fill(0);
  assert.equal(sampleBackdrop(view, 4000, 10), null);
});

test('semantic regional geometry is deterministic, cacheable and rejects malformed ranges', async () => {
  const input = job();
  assert.ok(input.samples[0].keep);
  const a = buildRegion(input), b = buildRegion(job());
  assert.deepEqual(a, b);
  assert.deepEqual(HlodClusterCodec.decode(HlodClusterCodec.encode(a)), a);
  assert.throws(() => HlodClusterCodec.encode({ ...a, ends: [9] }));
  assert.equal(a.ends.length, input.samples.length);
  assert.ok(a.indices.every(i => i < a.positions.length/3));
  assert.deepEqual(await regionKey(input), await regionKey(job()));
  input.samples[1].y++;
  assert.notDeepEqual(await regionKey(input), await regionKey(job()));
});

test('one region draw drops only the published town and restores it on eviction', () => {
  const j = job(), group = new Group(), material = regionalMaterial(options), src = sources();
  j.payload = buildRegion(j);
  const original = j.payload.indices.slice();
  drainSteps(stageRegion(j, group, material, null));
  j.mesh.position.set(origin.x, 0, origin.z);
  const camera = new PerspectiveCamera();
  const update = () => selectRegion(j, { x: 0, z: 0 }, camera, 1440, options, 1, src);
  update();
  assert.equal(group.children.length, 1);
  assert.equal(j.mesh.geometry.drawRange.count, original.length);
  const version = j.mesh.geometry.index.version;
  update();
  assert.equal(j.mesh.geometry.index.version, version);
  src.towns.skyline.towns.set(12, {});
  update();
  assert.equal(j.mesh.geometry.drawRange.count, original.length - j.payload.ends[0]);
  src.towns.skyline.towns.clear();
  update();
  assert.deepEqual(j.mesh.geometry.index.array, original);
  assert.deepEqual(j.payload.indices, original);
  j.mesh.geometry.dispose();
  material.dispose();
});

test('a late cache reply after cancellation cannot stage a stale region', async () => {
  let release;
  const promise = new Promise(resolve => { release = resolve; });
  const a = job(), b = job();
  const builds = new RegionalBuilds({ enabled: true, get: () => promise });
  const pending = builds.submit(a);
  builds.cancel();
  release(buildRegion(a));
  await pending;
  assert.equal(a.payload, undefined);
  await builds.submit(b);
  assert.equal(b.state, 'staging');
  assert.equal(builds.pending, null);
});

test('resident cap, budget yield, camera cut, rebase and shutdown', () => {
  const src = sources(), view = backdrop(), camera = new PerspectiveCamera();
  const scene = new Scene(), offset = { x: 0, z: 0 };
  const terrain = { scene, floatingOrigin: { getState: () => offset } };
  const layer = new RegionalHlodView({ terrain, backdrop: view, config, ...src });
  const focus = { x: 0, z: 0 };
  const wanted = regionalTargets(focus, null, options);
  assert.equal(wanted.length, options.residentLimit);
  layer.update(focus, 0, camera, 1440, 1, () => true);
  assert.ok([...layer.regions.values()].every(r => r.state === 'queued'));
  for (let i = 1; i < 50; i++) layer.update(focus, i*60, camera, 1440, 1, () => false);
  assert.ok(layer.root.children.length > 0);
  const first = layer.root.children[0], x = first.position.x;
  offset.x = 4096;
  layer.update(focus, 3000, camera, 1440, 1, () => true);
  assert.equal(first.position.x, x - 4096);
  view.geometry.attributes.position.version++;
  layer.update(focus, 3100, camera, 1440, 1, () => true);
  assert.equal(first.parent, layer.root);
  layer.update({ x: 90000, z: 0 }, 4000, camera, 1440, 1, () => true);
  assert.equal(first.parent, null);
  layer.dispose();
  assert.equal(scene.children.length, 0);
});

test('local terrain edits invalidate only touched regions and include both sides of seams', async () => {
  const { watchClusterEdits, clusterOverrides } = await import('../src/editor/stylized/hlod/ClusterEdits.js');
  const touched = [];
  let listener;
  const store = { tileSize: 2, subscribe(fn) { listener = fn; return () => { listener = null; }; },
    tileOverrides: { size: 1, entriesInRect: (...bounds) => bounds } };
  const stop = watchClusterEdits(store, 256, 0, (i,j) => touched.push([i,j]), () => touched.push('reset'));
  listener({ kind: 'height', vertices: [{ x: -128, z: 50 }, { x: -128, z: 51 }] });
  assert.deepEqual(touched, [[-2,0],[-1,0]]);
  listener({ kind: 'tile', cells: [{ x: 20, z: -30 }] });
  assert.deepEqual(touched.at(-1), [0,-1]);
  assert.deepEqual(clusterOverrides(store, 0, -1, 256).tiles, [-1,129,-129,1]);
  listener({ kind: 'reset' });
  assert.equal(touched.at(-1), 'reset');
  stop();
  assert.equal(listener, null);
});

test('fallback yields mid-region and a fresh cache owner can restore the serialized result', async () => {
  const { DerivedCache } = await import('../src/cache/DerivedCache.js');
  const records = new Map();
  const persistentStore = {
    put(id, bytes) { records.set(id, { bytes }); return { stored: true }; },
    get: id => records.get(id),
  };
  const makeCache = () => new DerivedCache({ persistentStore, minGenerateMs: 0, maxWriteToGenerateRatio: Infinity });
  const first = makeCache(), builds = new RegionalBuilds(first), input = job();
  builds.fallback = true;
  await builds.submit(input);
  let steps = 0;
  builds.advance(() => ++steps > 2);
  assert.equal(input.state, 'fallback');
  assert.equal(input.payload, undefined);
  builds.advance(() => false);
  assert.equal(input.state, 'staging');
  await first.flushWrites();
  assert.equal(records.size, 1);
  first.dispose();
  const fresh = makeCache(), restored = job();
  const reader = new RegionalBuilds(fresh);
  await reader.submit(restored);
  assert.equal(restored.state, 'staging');
  assert.deepEqual(restored.payload, input.payload);
  fresh.dispose();
});

test('covered frames still prepare regions and the first visible frame uses the latest origin without replay', () => {
  const view = backdrop(), camera = new PerspectiveCamera(), focus = { x: 0, z: 0 };
  const offset = { x: 0, z: 0 };
  const terrain = { scene: new Scene(), floatingOrigin: { getState: () => offset },
    interiorCells: { budget: { deferProxySelection: now => now > 0 && now < 100 } } };
  const layer = new RegionalHlodView({ terrain, backdrop: view, config, ...sources() });
  layer.update(focus, 0, camera, 1440, 1, () => true);
  let advances = 0;
  const advance = layer.advance.bind(layer);
  layer.advance = yieldNow => { advances++; advance(yieldNow); };
  for (let n = 1; n <= 49; n++) layer.update(focus, n * 2, camera, 1440, 1, () => false);
  const staged = [...layer.regions.values()].filter(r => r.mesh);
  assert.ok(staged.length);
  assert.ok(staged.every(r => !r.selected && !r.mesh.visible));
  offset.x = 8192;
  layer.update(focus, 100, camera, 1440, 1, () => true);
  assert.equal(advances, 50);
  assert.ok(staged.every(r => r.selected && r.mesh.position.x === r.origin.x - offset.x));
  layer.dispose();
});
