import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import test from 'node:test';
import yaml from 'js-yaml';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { BoxGeometry, Group, Matrix4, MeshBasicNodeMaterial, PerspectiveCamera, SphereGeometry, Triangle, Vector3 } from 'three/webgpu';
import { createBiomeUnderstoryPrototypes } from '../src/editor/stylized/flora/biomeUnderstoryPrototypes.js';
import { createForestDebrisPrototypes } from '../src/editor/stylized/forest/forestDebrisPrototypes.js';
import { DetailLevelPack, loadDetailLevelPack } from '../src/editor/stylized/lod/detail/DetailLevelPack.js';
import { DetailLevelSelector } from '../src/editor/stylized/lod/detail/DetailLevelSelector.js';
import { DetailVisibility } from '../src/editor/stylized/lod/detail/DetailVisibility.js';
import { DETAIL_LEVEL_DATA, DETAIL_LEVEL_MANIFEST, DETAIL_LEVEL_MIN_AREA, triangleArea } from '../src/editor/stylized/lod/detail/detailLevelBake.js';
import { createInstancedRenderers, disposeInstancedRenderers } from '../src/editor/stylized/lod/StylizedLodRuntime.js';
import { InstanceAnchor } from '../src/editor/stylized/lod/InstanceAnchor.js';
import { InstancePoolGrowth } from '../src/editor/stylized/lod/InstancePoolGrowth.js';

const asset = file => readFileSync(new URL(`../public/${file}`, import.meta.url));
const manifest = JSON.parse(asset(DETAIL_LEVEL_MANIFEST)), packed = asset(DETAIL_LEVEL_DATA);
const inflated = gunzipSync(packed);
const buffer = inflated.buffer.slice(inflated.byteOffset, inflated.byteOffset + inflated.length);
await MeshoptDecoder.ready;

test('every code-made plant has current levels that keep its leaf area, and coarser levels are smaller', () => {
  const config = yaml.load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8')).stylizedSurface;
  const environment = { config, baseUrl: '/' }, pack = new DetailLevelPack(manifest, buffer);
  const plants = [...createBiomeUnderstoryPrototypes(config, environment), ...createForestDebrisPrototypes(config.forestDebris, environment)];
  let full = 0, coarsest = 0;
  const corner = new Vector3(), nearest = new Vector3();
  for (const [index, plant] of plants.entries()) {
    const [{ geometry }] = plant.parts, original = geometry.index.array;
    assert.equal(pack.apply(plant), 1, `${plant.id} has levels`);
    const positions = geometry.attributes.position.array, ranges = geometry.userData.detailLevels;
    const area = triangleArea(positions, original);
    assert.deepEqual(geometry.index.array.slice(0, original.length), original.constructor === geometry.index.array.constructor
      ? original : geometry.index.array.constructor.from(original), 'the nearest plants keep their geometry');
    assert.deepEqual([geometry.drawRange.start, geometry.drawRange.count], [0, original.length]);
    full += original.length;
    coarsest += ranges.at(-1).count;
    for (const [level, { start, count, error }] of ranges.entries()) {
      if (level === 0) continue;
      const cut = geometry.index.array.subarray(start, start + count);
      assert.ok(count < ranges[level - 1].count && error > ranges[level - 1].error);
      assert.ok(cut.every(vertex => vertex < geometry.attributes.position.count));
      assert.ok(triangleArea(positions, cut) >= area * (DETAIL_LEVEL_MIN_AREA - 1e-4), `${plant.id} level ${level} is thinner`);
      // Distance from original vertices to the simplified surface, on a sample of the plants.
      if (index % 20 !== 0) continue;
      const triangles = Array.from({ length: count / 3 }, (_, i) => new Triangle(...[0, 1, 2].map(k => new Vector3().fromArray(positions, cut[i * 3 + k] * 3))));
      const distances = [];
      for (let i = 0; i < 150; i++) {
        corner.fromArray(positions, original[Math.floor(i * original.length / 150)] * 3);
        let best = Infinity;
        for (const triangle of triangles) best = Math.min(best, triangle.closestPointToPoint(corner, nearest).distanceTo(corner));
        distances.push(best);
      }
      distances.sort((a, b) => a - b);
      assert.ok(distances.at(-1) <= error * 1.5, `${plant.id} level ${level}: ${distances.at(-1)} m, allowed ${error}`);
    }
  }
  assert.ok(coarsest < full * 0.06, `${coarsest / 3} of ${full / 3} triangles`);
});

test('a plant that changed since the bake keeps its full geometry', t => {
  t.mock.method(console, 'warn', () => {});
  const id = Object.keys(manifest.plants)[0], geometry = new BoxGeometry();
  assert.equal(new DetailLevelPack(manifest, buffer).apply({ id, parts: [{ geometry }] }), 0);
  assert.equal(geometry.index.count, 36);
  assert.equal(geometry.userData.detailLevels, undefined);
});

test('the pack loads whether or not the host already unzipped it, and a missing one is not an error', async t => {
  const warned = t.mock.method(console, 'warn', () => {});
  const host = zipped => async url => String(url).includes('.json') ? new Response(asset(DETAIL_LEVEL_MANIFEST))
    : new Response(zipped ? packed : inflated, { headers: zipped ? {} : { 'content-encoding': 'gzip' } });
  for (const zipped of [true, false]) assert.ok(await loadDetailLevelPack('/', host(zipped)) instanceof DetailLevelPack);
  assert.equal(warned.mock.callCount(), 0);
  assert.equal(await loadDetailLevelPack('/', async () => new Response('', { status: 404 })), null);
});

test('a level is used only under the allowed error, and one already in use is held up to it', () => {
  const selector = new DetailLevelSelector(null, 1), errors = [0, 0.0025, 0.006, 0.015];
  assert.equal(selector.level(errors, 1000), 0);
  assert.equal(selector.level(errors, 390, 0), 0, 'under a pixel, but not by the margin');
  assert.equal(selector.level(errors, 390, 1), 1);
  assert.equal(selector.level(errors, 401, 1), 0);
  assert.equal(selector.level(errors, 100), 2);
  assert.equal(selector.level(errors, 10), 3);
  assert.equal(selector.level([0], 10), 0);
});

/** A sphere whose coarser levels are the first triangles of its own index: enough to follow the draws. */
function levelled() {
  const geometry = new SphereGeometry(0.3, 16, 8), full = geometry.index.count;
  geometry.setDrawRange(0, full);
  geometry.userData.detailLevels = [{ start: 0, count: full, error: 0 }, { start: 30, count: 90, error: 0.0025 }, { start: 120, count: 30, error: 0.015 }];
  return geometry;
}

function fixture(t, { firstInstance = true } = {}) {
  const root = new Group(), geometry = levelled(), material = new MeshBasicNodeMaterial(), prototypes = [[{ geometry, material }]];
  const target = { height: 0 };
  const renderer = { hasFeature: name => firstInstance && name === 'indirect-first-instance',
    getDrawingBufferSize: size => size.set(1920, 1080), getRenderTarget: () => target.height ? target : null };
  const options = { root, partsByPrototype: prototypes, name: 'levels', castShadow: false };
  const meshes = createInstancedRenderers({ ...options, capacity: 16 });
  const view = { root, prototypes, meshes, instanceAnchor: new InstanceAnchor(), layerName: 'levels',
    config: { enhancements: { detailLevels: true, detailMaxErrorPixels: 1 } },
    poolGrowth: () => new InstancePoolGrowth(meshes, { ...options, maxCapacity: 64 }),
    terrainView: { renderer, floatingOrigin: { getState: () => ({ x: 0, z: 0 }) } } };
  const visibility = new DetailVisibility(view), camera = new PerspectiveCamera(60, 16 / 9, 0.1, 500);
  t.after(() => { visibility.dispose(); disposeInstancedRenderers(root, meshes); geometry.dispose(); material.dispose(); });
  visibility.adopt([[-100, -1, -8, -50, -2].map(z => ({ matrix: new Matrix4().makeTranslation(0, 0, z), fade: 1, seed: 0 }))]);
  camera.updateProjectionMatrix();
  visibility.update(camera);
  return { visibility, camera, target, mesh: meshes[0][0] };
}

/** What the GPU would draw: each indirect draw's instances by depth, with its index range. */
function draws(mesh) {
  const { indirect, indirectOffset } = mesh.geometry;
  return indirectOffset.map(offset => {
    const [count, instances, start, baseVertex, first] = indirect.array.subarray(offset / 4, offset / 4 + 5);
    assert.equal(baseVertex, 0);
    return { start, count, z: Array.from({ length: instances }, (_, i) => mesh.instanceMatrix.array[(first + i) * 16 + 14]) };
  });
}

test('each plant in view is drawn once, by a range of the level its distance allows', t => {
  const { visibility, camera, mesh } = fixture(t);
  assert.equal(mesh.count, 5);
  assert.deepEqual(draws(mesh).map(({ start, z }) => [start, z.sort((a, b) => b - a)]), [[0, [-1, -2]], [30, [-8]], [120, [-50, -100]]]);
  camera.position.z = -45;
  visibility.update(camera);
  assert.deepEqual(draws(mesh).map(({ start, z }) => [start, z]), [[0, [-50]], [120, [-100]]], 'up close it is full again, and what is behind is gone');
});

test('zooming in brings back the detail before the frame is drawn', t => {
  const { visibility, camera, mesh } = fixture(t);
  camera.fov = 3;
  camera.updateProjectionMatrix();
  visibility.update(camera, () => true, () => {});
  assert.ok(draws(mesh).find(({ z }) => z.includes(-50)).start !== 120);
});

test('without first-instance draws every plant is drawn in full', t => {
  const { mesh } = fixture(t, { firstInstance: false });
  assert.equal(mesh.geometry.indirect, null);
  assert.equal(mesh.count, 5);
  assert.ok(mesh.geometry.drawRange.start === 0 && mesh.geometry.drawRange.count === mesh.geometry.index.count);
});

test('a reflection picks its own level, from its size and its nearest plant', t => {
  const { visibility, camera, target } = fixture(t);
  visibility.withAuxiliaryCamera(camera, () => {});
  visibility.update(camera);
  const levelAt = (height, x) => {
    target.height = height;
    const eye = new PerspectiveCamera(90, 1, 0.1, 500);
    eye.position.x = x;
    eye.updateMatrixWorld();
    let start = null;
    visibility.withAuxiliaryCamera(eye, () => { start = visibility.auxiliary.meshes[0][0].geometry.drawRange.start; });
    return start;
  };
  assert.equal(levelAt(256, 30), 120);
  assert.equal(levelAt(256, 1.5), 30);
  assert.equal(levelAt(4096, 1.5), 0);
});
