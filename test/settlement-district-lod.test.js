import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene, Vector3 } from 'three/webgpu';
import { DEFAULT_SETTLEMENT_VISUAL_QUALITY, resolveSettlementVisualQualityConfig } from '../src/config/SettlementVisualQualityConfig.js';
import { DISTRICT_LOD, districtKey, updateDistrictTargets, validDistrictRanges } from '../src/editor/world/settlements/view/SettlementDistrictLod.js';
import { prepareSettlementSkyline } from '../src/editor/world/settlements/view/SettlementSkylineData.js';
import { SettlementSkyline } from '../src/editor/world/settlements/view/SettlementSkyline.js';
import { settlementDistrictDrawn } from '../src/editor/world/settlements/view/SettlementSelection.js';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';

const settings = { enabled: true, nearMetres: 360, farMetres: 440 };

function plan(count = 100) {
  return {
    profile: { style: SETTLEMENT_STYLES[0] },
    buildings: Array.from({ length: count }, (_, i) => ({
      kind: 'house', variant: 0, x: (i % 10) * 20 - 100, z: Math.floor(i / 10) * 20 - 100,
      width: 8, depth: 6, pad: 10, yaw: 0,
    })),
  };
}

test('district geometry covers the original mesh without cross-district indices', () => {
  const source = plan();
  const arrays = prepareSettlementSkyline(source);
  assert.ok(validDistrictRanges(arrays));
  assert.ok(arrays.districts.length > 1);
  assert.deepEqual(arrays.districts, prepareSettlementSkyline(source).districts);
  for (const range of arrays.districts) {
    const expected = source.buildings.filter(b => districtKey(b.x, b.z) === range.key).length;
    assert.equal(range.indexCount, expected * 42);
    const indices = arrays.indices.subarray(range.indexStart, range.indexStart + range.indexCount);
    assert.ok(indices.every(i => i >= range.vertexStart && i < range.vertexStart + range.vertexCount));
  }
  assert.equal(prepareSettlementSkyline(plan(DISTRICT_LOD.minBuildings - 1)).districts.length, 0);
  assert.equal(validDistrictRanges({ ...arrays, districts: [{ ...arrays.districts[0], vertexStart: 1 }, ...arrays.districts.slice(1)] }), false);
});

test('district policy is opt-in, uses edge distance and hysteresis, and clears stale coverage', () => {
  const town = { centre: { x: 1000, z: -1000 }, districts: [{ key: '0,0', sphere: { center: [0, 10, 0], radius: 50 } }] };
  const site = {};
  const focus = x => ({ x, z: -1000 });
  assert.equal(updateDistrictTargets(site, null, focus(0), settings), false);
  assert.equal(updateDistrictTargets(site, town, focus(0), { ...settings, enabled: false }), false);
  assert.equal(updateDistrictTargets(site, town, focus(600), settings), true);
  assert.equal(site.districtTargets.size, 0);
  site.districtCoverage = new Map([['0,0', {}], ['other', {}]]);
  assert.equal(updateDistrictTargets(site, town, focus(500), settings), true);
  assert.ok(site.districtTargets.has('0,0'));
  assert.equal(site.districtCoverage.has('0,0'), false);
  assert.equal(site.districtCoverage.has('other'), true);
  assert.equal(updateDistrictTargets(site, town, focus(580), settings), false);
  assert.ok(site.districtTargets.has('0,0'));
  assert.equal(updateDistrictTargets(site, town, focus(650), settings), true);
  assert.equal(site.districtTargets.size, 0);
  assert.equal(updateDistrictTargets(site, null, focus(0), settings), true);
  assert.equal(site.districtEnabled, false);
});

test('district publication waits for detailed meshes and respects per-district ownership', () => {
  const root = {};
  const mesh = { parent: root, count: 1, visible: true };
  const entry = { near: { meshes: [mesh] } };
  const view = { root, pool: { get: () => entry } };
  const site = { surfaces: {}, pavingReady: true, districtTargets: new Set(),
    districtCoverage: new Map([['a', { complete: true, required: new Map([['house', new Set(['near'])]]) }]]) };
  assert.equal(settlementDistrictDrawn(view, site, 'a'), true);
  assert.equal(settlementDistrictDrawn(view, site, 'b'), false);
  mesh.visible = false;
  assert.equal(settlementDistrictDrawn(view, site, 'a'), false);
  mesh.visible = true;
  site.districtTargets.add('a');
  assert.equal(settlementDistrictDrawn(view, site, 'a'), false);
});

test('published district meshes rebase, hide independently and release every geometry', t => {
  const arrays = prepareSettlementSkyline(plan());
  const drawn = new Set();
  const skyline = new SettlementSkyline({ scene: new Scene(), districtEnabled: true,
    isDistrictDrawn: (_id, key) => drawn.has(key) });
  t.after(() => skyline.dispose());
  const job = skyline.install(7, arrays, { x: 1000, z: -1000 });
  while (!job.next().done) { /* drain the installation */ }
  const town = skyline.towns.get(7);
  assert.equal(town.districts.length, arrays.districts.length);
  const [first, second] = town.districts;
  drawn.add(first.key);
  skyline.update({ x: 0, z: 0 }, { x: 4096, z: -4096 });
  assert.equal(town.mesh.position.x + 4096, 1000);
  assert.equal(town.mesh.position.z - 4096, -1000);
  assert.equal(first.mesh.visible, false);
  assert.equal(second.mesh.visible, true);
  let disposals = 0;
  for (const { mesh } of town.districts) mesh.geometry.addEventListener('dispose', () => disposals++);
  skyline.clear();
  assert.equal(disposals, arrays.districts.length);
  assert.equal(skyline.root.children.length, 0);
});

test('skyline wall and roof normals face outward', () => {
  const source = plan(1);
  Object.assign(source.buildings[0], { x: 0, z: 0 });
  const { positions, indices } = prepareSettlementSkyline(source);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), normal = new Vector3(), mid = new Vector3();
  for (let i = 0; i < indices.length; i += 3) {
    a.fromArray(positions, indices[i] * 3);
    b.fromArray(positions, indices[i + 1] * 3);
    c.fromArray(positions, indices[i + 2] * 3);
    mid.copy(a).add(b).add(c).divideScalar(3);
    normal.crossVectors(b.sub(a), c.sub(a));
    if (i >= 24 && i < 36) assert.ok(normal.y > 0);
    else assert.ok(normal.x * mid.x + normal.z * mid.z > 0);
  }
});

test('district LOD configuration rejects invalid thresholds', () => {
  assert.equal(resolveSettlementVisualQualityConfig(DEFAULT_SETTLEMENT_VISUAL_QUALITY).districtLod.enabled, false);
  assert.throws(() => resolveSettlementVisualQualityConfig({ ...DEFAULT_SETTLEMENT_VISUAL_QUALITY,
    districtLod: { enabled: true, nearMetres: 440, farMetres: 360 } }));
});
