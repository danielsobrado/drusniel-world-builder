import assert from 'node:assert/strict';
import test from 'node:test';
import { withReflectionCapture } from '../src/render/reflections/ReflectionCapture.js';
import { isReflectionPreparationDraw, WaterReflectionController } from '../src/render/reflections/WaterReflectionController.js';
import { withDrawPreparation } from '../src/render/preparation/DrawPreparation.js';

function node(properties = {}, children = []) {
  const object = {
    visible: true, frustumCulled: true, userData: {}, parent: null, children,
    traverse(visit) { visit(this); for (const child of this.children) child.traverse(visit); },
    traverseVisible(visit) { if (!this.visible) return; visit(this); for (const child of this.children) child.traverseVisible(visit); },
    ...properties,
  };
  for (const child of children) child.parent = object;
  return object;
}

test('nested scenery draws qualify for cube preparation and isolated excluded branches do not', () => {
  const mesh = node(), group = node({}, [mesh]), root = node({}, [group]), unrelated = node();
  assert.equal(isReflectionPreparationDraw(mesh, [root]), true);
  assert.equal(isReflectionPreparationDraw(mesh, [unrelated]), false);
  assert.equal(isReflectionPreparationDraw(unrelated, [undefined, null]), false);
  group.userData.excludeFromCubeReflection = true;
  assert.equal(isReflectionPreparationDraw(mesh, [root], true), false);
  assert.equal(isReflectionPreparationDraw(mesh, [root], false), true);
  delete group.userData.excludeFromCubeReflection;
  root.userData.excludeFromReflection = true;
  assert.equal(isReflectionPreparationDraw(mesh, [root], true), false);
});

test('streamed nested scenery triggers only one reflection preparation per batch', () => {
  const a = node(), b = node(), root = node({}, [node({}, [a, b])]);
  let renders = 0;
  const controller = Object.assign(Object.create(WaterReflectionController.prototype), {
    disposed: false, capturing: false, layerIsolation: true,
    renderPreparation: () => renders++,
  });
  controller.prepareDraws([a, b], [root]);
  assert.equal(renders, 1);
  root.userData.excludeFromReflection = true;
  controller.prepareDraws([a, b], [root]);
  assert.equal(renders, 1);
  controller.capturing = true;
  delete root.userData.excludeFromReflection;
  controller.prepareDraws([a], [root]);
  assert.equal(renders, 1);
});

test('reflection capture restores a shadow shared by multiple owners', () => {
  const shadow = { autoUpdate: true, needsUpdate: true };
  const owners = [node({ shadow }), node({ shadow })];
  const scene = node({}, owners), hidden = node();
  let target = 'main', mrt = 'main';
  const renderer = { autoClear: false, getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    getMRT: () => mrt, setMRT: value => { mrt = value; } };
  const scratch = { states: [], shadows: [], shadowOwners: new Set(owners) };
  assert.throws(() => withReflectionCapture(renderer, scene, [hidden], () => {
    assert.equal(shadow.autoUpdate, false);
    assert.equal(shadow.needsUpdate, false);
    throw new Error('render failure');
  }, scratch), /render failure/);
  assert.deepEqual(shadow, { autoUpdate: true, needsUpdate: true });
  assert.equal(hidden.visible, true);
  assert.equal(renderer.autoClear, false);
});

function casterFixture(castShadow) {
  const geometry = { drawRange: { start: 0, count: 6 }, setDrawRange(start, count) { this.drawRange = { start, count }; } };
  const target = node({ geometry, castShadow });
  const active = node({ isLight: true, castShadow: true, shadow: { autoUpdate: false, needsUpdate: false } });
  const inactive = node({ isLight: true, castShadow: true, shadow: { autoUpdate: false, needsUpdate: false } });
  const scene = node({}, [target, active, node({ visible: false }, [inactive])]);
  return { geometry, target, active, inactive, scene };
}

test('a streamed caster requests a cached active shadow during preparation and invalidates it afterward', () => {
  const { geometry, target, active, inactive, scene } = casterFixture(true);
  assert.throws(() => withDrawPreparation(scene, [target], () => {
    assert.equal(active.shadow.needsUpdate, true);
    assert.equal(active.shadow.autoUpdate, false);
    assert.equal(inactive.shadow.needsUpdate, false);
    assert.equal(geometry.drawRange.count, 0);
    active.shadow.needsUpdate = false;
    throw new Error('render failure');
  }), /render failure/);
  assert.equal(active.shadow.needsUpdate, true);
  assert.equal(inactive.shadow.needsUpdate, false);
  assert.equal(geometry.drawRange.count, 6);
});

test('non-casters do not request an extra cached shadow during preparation', () => {
  const { target, active, scene } = casterFixture(false);
  withDrawPreparation(scene, [target], () => assert.equal(active.shadow.needsUpdate, false));
  // Existing invalidation policy remains unchanged after preparation.
  assert.equal(active.shadow.needsUpdate, true);
});
