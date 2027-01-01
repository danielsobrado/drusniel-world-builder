import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { DoubleSide, Group, PlaneGeometry, Raycaster, Triangle, Vector3 } from 'three/webgpu';
import { cutEntrance } from '../src/editor/performance/qa/tavern/DoorwayCut.js';
import { createTavernReview } from '../src/editor/performance/qa/tavern/TavernFixture.js';
import { tavernCameras } from '../src/editor/performance/qa/tavern/TavernCameras.js';
import { SettlementSite } from '../src/editor/world/settlements/view/SettlementSite.js';
import { SettlementPlacementGrid } from '../src/editor/world/settlements/view/SettlementPlacementGrid.js';

const control = JSON.parse(readFileSync('docs/plans/interior-hybrid-gi/fixtures/marlne.json', 'utf8'));
const settings = yaml.load(readFileSync('config/qa/marlne-tavern.yaml', 'utf8'));
const { building, cameras, index } = control.rooms.find(room => room.building.kind === 'tavern');
const entry = { settlement: { id: control.town.burgId, name: control.town.name } };
const style = { key: control.town.style, style: 'limestone', topStyle: 'slate', finishes: ['limewash', 'masonry', 'ochre'] };
const plan = { profile: { style }, buildings: { [index]: building } };

test('only the frozen tavern gets a private shell and neighbours keep placement indices', () => {
  const match = createTavernReview(control, settings, 'open');
  assert.equal(match({ settlement: { ...entry.settlement, id: 18 } }, plan), null);
  assert.throws(() => match(entry, { ...plan, buildings: {} }), /tavern changed/);
  assert.throws(() => createTavernReview(control, settings, 'ajar')(entry, plan), /open or closed/);
  const placements = [0, 1, 2].map(x => ({ x, z: 0, standalone: x === 1 }));
  assert.deepEqual([...new SettlementPlacementGrid(placements).cells[0].indices], [0, 2]);
  const poses = tavernCameras(control, settings);
  for (const [name, camera] of Object.entries(cameras)) assert.deepEqual(poses[name], camera);
  for (const name of Object.keys(settings.views)) assert.ok(Number.isFinite(poses[name].pitch));
});

test('shell cut preserves area outside the opening and interpolates UVs on both mesh formats', () => {
  for (const indexed of [true, false]) {
    const plane = new PlaneGeometry(4, 4).translate(0, 2, 3);
    const mesh = cutEntrance(indexed ? plane : plane.toNonIndexed(), { doorLeft: -0.8, doorRight: 0.8, inner: 2 }, 0, 2.1);
    const { position, uv, normal } = mesh.attributes;
    assert.equal(position.count, uv.count);
    assert.equal(position.count, normal.count);
    let area = 0;
    for (let i = 0; i < mesh.index.count; i += 3) {
      const t = new Triangle().setFromAttributeAndIndices(position, ...mesh.index.array.slice(i, i + 3));
      area += t.getArea();
    }
    assert.ok(Math.abs(area - (16 - 1.6 * 2.1)) < 1e-5);
    for (const i of mesh.index.array) {
      assert.ok(Math.abs(uv.getX(i) - (position.getX(i) + 2) / 4) < 1e-6);
      assert.ok(Math.abs(uv.getY(i) - position.getY(i) / 4) < 1e-6);
    }
  }
});

for (const state of ['open', 'closed']) {
  test('two-way street aperture, material targets and ' + state + ' storeroom', t => {
    const review = createTavernReview(control, settings, state)(entry, plan);
    const site = Object.assign(Object.create(SettlementSite.prototype), {
      review, paving: new Group(), pavingArrays: [], interiorArrays: [], surfaces: {},
      getDrawPreparation: () => null, releaseSurfaces: () => {},
    });
    t.after(() => site.dispose());
    assert.equal(site.installPaving(), true);
    const meshes = [...site.paving.children];
    let releases = 0;
    for (const mesh of meshes) mesh.geometry.addEventListener('dispose', () => releases++);
    const roles = new Map();
    for (const mesh of meshes) {
      mesh.updateMatrixWorld();
      mesh.material.side = DoubleSide;
      roles.set(mesh.userData.interiorKey, mesh);
    }
    assert.equal(roles.has('exterior'), false);
    assert.equal(roles.get('sky').geometry.index.count, 6);
    assert.ok(roles.has('cloth'));
    assert.equal(roles.get('polished').material.metalness, settings.metal.metalness);
    assert.equal(roles.get('wet').material.roughness, settings.wet.roughness);
    function blocked(x, y, z, dx, dz) {
      const up = new Vector3(0, 1, 0), turn = building.yaw - Math.PI;
      const from = new Vector3(-x, y, z).applyAxisAngle(up, -turn).add(new Vector3(building.x, building.pad, -building.z));
      const delta = new Vector3(-dx, 0, dz).applyAxisAngle(up, -turn);
      const ray = new Raycaster(from, delta.clone().normalize(), 0, delta.length());
      return ray.intersectObjects(meshes, false).length > 0;
    }
    for (const x of [-0.6, 0, 0.6]) {
      for (const y of [0.5, 1.7]) {
        assert.equal(blocked(x, y, 1.9, 0, 3.3), false, 'street at ' + [x, y]);
        assert.equal(blocked(x, y, 5.2, 0, -3.3), false, 'hall at ' + [x, y]);
      }
    }
    for (const x of [-0.9, 0.9]) assert.ok(blocked(x, 1.7, 1.9, 0, 3.3));
    assert.ok(blocked(0, 2.14, 1.9, 0, 3.3));
    assert.ok(blocked(0.9, 1.7, 0.5, 1.5, 0));
    assert.equal(blocked(0.9, 1.7, settings.partition.centre, 1.5, 0), state === 'closed');
    site.centre = { x: 0, z: 0 };
    site.cullInteriors({ x: 2000, z: 2000 }, 30, 5);
    assert.equal(roles.get('wet').visible, false);
    assert.ok(meshes.some(m => m.userData.reviewShell && m.visible));
    site.dispose();
    assert.equal(releases, meshes.length);
  });
}
