import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { Group, PerspectiveCamera, WebGPUCoordinateSystem, WebGLCoordinateSystem } from 'three/webgpu';
import { vec3 } from 'three/tsl';
import { InteriorRenderBudget } from '../src/editor/world/settlements/view/interior/InteriorRenderBudget.js';
import { beamFraction } from '../src/editor/world/settlements/view/interior/WindowShaft.js';
import { evaluateShaderNode } from './helpers/evaluateShaderNode.js';

const { indoor } = yaml.load(readFileSync('config/qa/interior-bounce.yaml', 'utf8'));

function scene(yaw, system) {
  const camera = new PerspectiveCamera(65, 1.7, 0.03, 500);
  camera.coordinateSystem = system;
  camera.updateProjectionMatrix();
  const paving = new Group();
  new Group().add(paving);
  paving.position.set(45, 0, -70);
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const meshes = [new Group()], other = new Group();
  const site = { paving, surfaceResidencyMeshes: [...meshes, other] };
  const building = { x: 10, z: -16, pad: 3, kind: 'tavern', variant: 0, door: { height: 2 } };
  const shell = { x0: -4, x1: 4, back: -4, inner: 4, doorLeft: -0.5, doorRight: 0.8 };
  const room = { building, shell, site, cos, sin, meshes };
  const view = { interiorResidency: { state: { room, patch: {} } }, slots: [{ mesh: new Group() }],
    settlementView: { root: new Group(), sites: new Set([site]) } };
  const look = (z, toward, h = 1.5) => {
    camera.position.set(paving.position.x + building.x + sin * z, building.pad + h, paving.position.z - building.z - cos * z);
    camera.lookAt(camera.position.x + sin * toward, camera.position.y, camera.position.z - cos * toward);
  };
  look(0, -1);
  return { view, camera, look, room, other };
}

test('rotated and rebased rooms restore the world before approaching or seeing the exit', () => {
  const budget = new InteriorRenderBudget(indoor);
  for (const yaw of [0, Math.PI / 2, 1.213, -2.3]) for (const system of [WebGPUCoordinateSystem, WebGLCoordinateSystem]) {
    const { view, camera, look, room } = scene(yaw, system);
    const covered = () => budget.covered(view, camera);
    assert.ok(covered());
    look(0, 1);
    assert.equal(covered(), false);
    look(3.5, -1);
    assert.equal(covered(), false);
    look(0, -1, 4);
    assert.equal(covered(), false);
    assert.equal(budget.shaft.density.value, 0);
    room.site.paving.position.x -= 10000;
    look(0, -1);
    assert.ok(covered());
    view.interiorResidency.state.patch = null;
    assert.equal(covered(), false);
    assert.equal(budget.shaft.density.value, 0);
  }
});

test('restore only suppressed draws and automatic shadows, never hide the resident cell', () => {
  const { view, camera, room, other } = scene(0, WebGPUCoordinateSystem);
  const budget = new InteriorRenderBudget(indoor);
  const shadow = { autoUpdate: true }, pending = { autoUpdate: true, needsUpdate: true };
  const skyView = { mesh: new Group(), directional: { shadow }, cascades: { node: { lights: [{ shadow: pending }] } } };
  const treeView = { root: new Group() };
  treeView.root.visible = false;
  const surface = { skyView, treeView, detailViews: [], slots: [], waterSlots: [{ mesh: new Group() }] };
  const suppressed = [skyView.mesh, other, view.slots[0].mesh, view.settlementView.root, surface.waterSlots[0].mesh];
  assert.ok(budget.begin(view, surface, camera));
  assert.ok(suppressed.every(object => !object.visible));
  assert.equal(shadow.autoUpdate, false);
  assert.ok(pending.autoUpdate && room.meshes[0].visible);
  budget.end();
  assert.ok(suppressed.every(object => object.visible));
  assert.ok(shadow.autoUpdate && !treeView.root.visible);
  assert.equal(budget.culled, suppressed.length);
});

test('finite shaft clips at the receiver, bars and pane edges, including parallel rays', () => {
  const path = (a, b, bar) => evaluateShaderNode(beamFraction(vec3(...a), vec3(...b), vec3(1, 1, 1), bar));
  assert.equal(path([-2, 0, 0], [4, 0, 0]), 0.5);
  assert.equal(path([2, 0, 0], [-4, 0, 0]), 0.5);
  assert.equal(path([-2, 0, 0], [0.5, 0, 0]), 0);
  assert.equal(path([-2, 2, 0], [4, 0, 0]), 0);
  assert.equal(path([0, 0, 0], [0, 0, 0]), 1);
  assert.equal(path([-2, 0, 0], [4, 0, 0], 0.25), 0);
  assert.equal(path([-2, -2, 0], [4, 4, 0], 0.25), 0.375);
});
