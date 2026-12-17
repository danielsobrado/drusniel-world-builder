import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { Float32BufferAttribute, Group, PerspectiveCamera, WebGPUCoordinateSystem, WebGLCoordinateSystem } from 'three/webgpu';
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

test('outdoor cadence resets on turns, rebases, chunk changes and departure', () => {
  const { view, camera, look } = scene(0, WebGPUCoordinateSystem);
  const budget = new InteriorRenderBudget(indoor);
  const origin = { x: 0, z: 0 };
  view.floatingOrigin = { getState: () => origin };
  const update = ms => {
    budget.update(view, camera, ms);
    return budget.deferLand;
  };
  for (let frame = 0; frame < 60; frame++) update(1000 * frame / 60);
  assert.equal(budget.deferredFrames, 50);
  origin.x++;
  assert.equal(update(985), false);
  assert.equal(update(986), true);
  view.focusChunkKey = '1:2';
  assert.equal(update(987), false);
  look(0, 1);
  assert.equal(update(988), false);
  assert.equal(budget.inside, 1);
  look(0, -1);
  assert.equal(update(989), false);
  assert.equal(update(990), true);
  look(6, -1);
  assert.equal(update(991), false);
  assert.equal(budget.environment.weight.value, 0);
});

test('exposure is frame-rate independent, bounded across pauses and returns to the sky scale', () => {
  const stops = indoor.adaptation.stops;
  for (const hz of [30, 60, 120]) {
    const { adaptation } = new InteriorRenderBudget(indoor);
    for (let i = 0; i <= hz; i++) adaptation.update(i * 1000 / hz, 1);
    const expected = stops * (1 - Math.exp(-1 / indoor.adaptation.enterSeconds));
    assert.ok(Math.abs(adaptation.scale - 2 ** expected) < 1e-8);
    adaptation.update(100000, 1);
    assert.ok(adaptation.scale > 2 ** expected && adaptation.scale < 2 ** stops);
    for (let i = 1; i <= 5 * hz; i++) adaptation.update(100000 + i * 1000 / hz, 0);
    assert.equal(adaptation.scale, 1);
  }
});

test('environment uses only the occupied ranges, then the replacement geometry', () => {
  const { view, camera, room } = scene(0, WebGPUCoordinateSystem);
  const budget = new InteriorRenderBudget(indoor);
  const attr = values => new Float32BufferAttribute(values, 3);
  const geometry = { index: { array: [0, 1, 2, 3], count: 4 }, attributes: {
    color: attr([1, 1, 1, 1, 0, 0, 0, 1, 0, 0, 0, 1]),
    normal: attr([0, 1, 0, 0, 1, 0, 0, -1, 0, 1, 0, 0])
  } };
  room.meshes[0].geometry = geometry;
  room.ranges = [{ slot: 0, start: 1, count: 3 }];
  budget.covered(view, camera);
  const { floor, ceiling, walls } = budget.environment;
  assert.deepEqual(floor.value.toArray(), [1, 0, 0]);
  assert.deepEqual(ceiling.value.toArray(), [0, 1, 0]);
  assert.deepEqual(walls.value.toArray(), [0, 0, 1]);
  view.interiorResidency.state = { room, patch: {}, meshes: [{ geometry }] };
  budget.covered(view, camera);
  assert.deepEqual(floor.value.toArray(), [1, 0.5, 0.5]);
});

test('invalid optical and cadence settings are rejected', () => {
  for (const change of [{ landIntervalMs: -1 }, { environment: { samples: 0, gain: 1 } },
    { adaptation: { ...indoor.adaptation, leaveSeconds: 0 } }, { dust: { ...indoor.dust, spacing: 0 } }]) {
    assert.throws(() => new InteriorRenderBudget({ ...indoor, ...change }));
  }
});

test('vista and proxy roots restore before a turn or exit at every tested cadence', () => {
  for (const hz of [30, 60, 120]) {
    const { view, camera, look } = scene(1.2, WebGPUCoordinateSystem);
    const budget = new InteriorRenderBudget(indoor);
    const surface = { slots: [], waterSlots: [], detailViews: [] };
    const backdrop = new Group(), sector = new Group(), regional = new Group(), unpublished = new Group();
    backdrop.add(sector);
    unpublished.visible = false;
    view.exteriorProxyRoots = [backdrop, regional, unpublished];
    view.floatingOrigin = { getState: () => ({ x: 0, z: 0 }) };
    for (let frame = 0; frame < hz; frame++) {
      const now = frame * 1000 / hz;
      const phase = frame % 5;
      const hidden = phase < 2;
      look(phase === 4 ? 5 : phase === 3 ? 3.5 : 0, phase === 2 ? 1 : -1);
      assert.equal(budget.update(view, camera, now), hidden);
      assert.equal(budget.deferProxySelection(now), phase === 1);
      assert.equal(budget.deferProxySelection(now + 1), false);
      try {
        assert.equal(budget.begin(view, surface, camera), hidden);
        assert.equal(backdrop.visible, !hidden);
        assert.equal(regional.visible, !hidden);
        assert.equal(sector.visible, true);
        let visible = false;
        backdrop.traverseVisible(node => { if (node === sector) visible = true; });
        assert.equal(visible, !hidden);
      } finally {
        budget.end();
      }
      assert.ok(backdrop.visible && regional.visible && !unpublished.visible);
    }
    assert.equal(budget.proxyRootsSkipped, hz / 5 * 4);
  }
});
