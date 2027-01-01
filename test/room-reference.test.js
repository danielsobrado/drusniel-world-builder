import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import test from 'node:test';
import yaml from 'js-yaml';
import { BufferAttribute, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, Vector3 } from 'three/webgpu';
import { referenceCameras, referenceLights, referenceMesh } from '../scripts/lib/interior-review/reference.mjs';
import { tavernLayout } from '../src/editor/performance/qa/tavern/TavernLayout.js';
import { HOUSE_SHELL } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';

const control = JSON.parse(readFileSync('docs/plans/interior-hybrid-gi/fixtures/marlne.json'));
const settings = yaml.load(readFileSync('config/qa/marlne-tavern.yaml', 'utf8'));
const config = yaml.load(readFileSync('config/qa/marlne-reference.yaml', 'utf8'));
const { building } = control.rooms.find(room => room.building.kind === 'tavern');
const room = tavernLayout(building, settings, config.store);
const cameras = referenceCameras(control, settings, building);
const blenderPoint = (x, y, z) => {
  const c = Math.cos(building.yaw), s = Math.sin(building.yaw);
  return new Vector3(c * x + s * z, c * z - s * x, y);
};

test('Cycles eyes and view targets agree with the footprint after the axis change', () => {
  const approach = new Matrix4().fromArray(cameras.approach.matrix);
  const position = new Vector3().setFromMatrixPosition(approach);
  assert.ok(position.distanceTo(blenderPoint(0, 1.7, 5.2)) < 1e-6);
  assert.equal(Object.keys(cameras).length, 13);
  for (const [name, { target: [x, y, z] }] of Object.entries(settings.views)) {
    const camera = new Matrix4().fromArray(cameras[name].matrix);
    assert.ok(Math.abs(camera.determinant() - 1) < 1e-8);
    const target = blenderPoint(x, y + HOUSE_SHELL.floorOffset, z).applyMatrix4(camera.invert());
    assert.ok(Math.hypot(target.x, target.y) < 1e-6 && target.z < 0, name);
  }
});

test('exported practical lights use floor height once and exclude synthetic sky lights', () => {
  const { sources, sun, exposure } = referenceLights(room, control.skies[0]);
  assert.equal(exposure, control.skies[0].exposure);
  assert.ok(Math.abs(new Vector3(...sun.direction).length() - 1) < 1e-6);
  const local = room.lights.filter(source => !source.sky);
  assert.equal(sources.length, local.length);
  for (const [i, { at: [x, y, z] }] of local.entries()) {
    const expected = blenderPoint(x, HOUSE_SHELL.floorOffset + y, z);
    assert.ok(expected.distanceTo(new Vector3(...sources[i].position)) < 1e-6);
  }
});

test('reference geometry preserves indices and normalized RGB, drops packed flags and flips only GLB UVs', () => {
  const geometry = new PlaneGeometry(2, 2);
  geometry.setAttribute('color', new BufferAttribute(new Uint8Array(4 * 4).fill(128), 4, true));
  const mesh = new Mesh(geometry, new MeshStandardMaterial());
  mesh.position.set(building.x, building.pad, -building.z);
  mesh.userData.interiorKey = 'props';
  const props = referenceMesh(mesh, building, config);
  assert.deepEqual(props.indices, [...geometry.index.array]);
  assert.deepEqual(props.colors.slice(0, 4), [128 / 255, 128 / 255, 128 / 255, 1]);
  assert.deepEqual(props.uvs.slice(0, 2), [0, 0]);
  assert.ok(new Vector3(...props.positions.slice(0, 3)).distanceTo(new Vector3(-1, 0, 1)) < 1e-6);
  mesh.userData.interiorKey = 'wood';
  assert.deepEqual(referenceMesh(mesh, building, config).uvs.slice(0, 2), [0, 1]);
  mesh.geometry.attributes.position.setX(0, NaN);
  assert.throws(() => referenceMesh(mesh, building, config), /Invalid mesh/);
});
