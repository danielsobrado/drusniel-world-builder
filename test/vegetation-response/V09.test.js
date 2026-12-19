import assert from 'node:assert/strict';
import test from 'node:test';
import { MeshStandardNodeMaterial } from 'three/webgpu';

import { DEFAULT_VEGETATION_RESPONSE_SETTINGS } from '../../src/editor/stylized/forest/vegetationResponseSettings.js';
import { configureVegetationResponse, vegetationResponseSelectorFromLocation, vegetationResponseState } from '../../src/editor/stylized/forest/vegetationResponse.js';
import { applyFoliageReactiveResponse, flutterPixelsCpu, foliageReactiveCpu } from '../../src/editor/stylized/forest/foliageReactive.js';
import {
  assignGrassMaterialData, assignTerrainMaterialData, assignTreeFoliageMaterialData,
} from '../../src/render/postprocessing/PostProcessingMaterialData.js';

const arm = mode => configureVegetationResponse(undefined, { selector: vegetationResponseSelectorFromLocation({ search: `?qaVisual=1&vegetationResponse=${mode}` }, true), log: { info() {} } });
const history = DEFAULT_VEGETATION_RESPONSE_SETTINGS.history;

test('flutter pixels follow the projection formula and fall with depth', () => {
  const view = { frequencyHz: 1, amplitudeMetres: 0.1, dt: 1 / 60, projectionY: 1.7, outputHeight: 900, near: 0.1 };
  const at5 = flutterPixelsCpu({ ...view, viewDepth: 5 });
  assert.ok(Math.abs(at5 - (2 * Math.PI * 0.1 / 60 * 1.7 * 900) / 10) < 1e-12);
  assert.ok(flutterPixelsCpu({ ...view, viewDepth: 50 }) < at5);
  assert.equal(flutterPixelsCpu({ ...view, viewDepth: 0 }), flutterPixelsCpu({ ...view, viewDepth: 0.1 }), 'near plane bounds it');
});

test('still foliage loses a little reactivity, fast flutter gains it, capped at maxReactive', () => {
  assert.ok(Math.abs(foliageReactiveCpu(0.55, 0, history) - (0.55 - history.stillReduction)) < 1e-12);
  assert.ok(Math.abs(foliageReactiveCpu(0.55, 100, history) - (0.55 + history.movingBoost)) < 1e-12);
  assert.equal(foliageReactiveCpu(0.84, 100, history), history.maxReactive);
  assert.equal(foliageReactiveCpu(0.02, 0, history), 0);
  let previous = -1;
  for (let px = 0; px <= 6; px += 0.25) {
    const value = foliageReactiveCpu(0.55, px, history);
    assert.ok(value >= previous);
    previous = value;
  }
});

const material = (assign) => assign(new MeshStandardNodeMaterial());

test('off: no MRT node; V09: foliage materials own their material output, once', () => {
  arm('off');
  const off = applyFoliageReactiveResponse(material(assignGrassMaterialData), 'grass');
  assert.equal(off.mrtNode, null);
  assert.deepEqual(vegetationResponseState().consumers, {});
  arm('V09');
  const grass = applyFoliageReactiveResponse(material(assignGrassMaterialData), 'grass');
  assert.ok(grass.mrtNode.outputNodes.material, 'the material output is replaced');
  const crown = applyFoliageReactiveResponse(material(assignTreeFoliageMaterialData), 'crown');
  assert.ok(crown.mrtNode);
  const owned = material(assignGrassMaterialData);
  const existing = { isNode: true };
  owned.mrtNode = existing;
  applyFoliageReactiveResponse(owned, 'grass');
  assert.equal(owned.mrtNode, existing, 'an existing MRT output is kept and counted as blocked');
  assert.ok(applyFoliageReactiveResponse.blocked >= 1);
  assert.deepEqual([...vegetationResponseState().consumers.V09].sort(), ['crown', 'grass']);
  arm('off');
});

test('the category is explicit: a terrain material or an unknown family is refused', () => {
  arm('V09');
  assert.throws(() => applyFoliageReactiveResponse(material(assignTerrainMaterialData), 'grass'), /category/);
  assert.throws(() => applyFoliageReactiveResponse(material(assignGrassMaterialData), 'crown'), /category/);
  assert.throws(() => applyFoliageReactiveResponse(material(assignGrassMaterialData), 'rock'), /unknown family/);
  arm('off');
});

test('negative control: V08 alone leaves the material masks untouched', () => {
  arm('V08');
  assert.equal(applyFoliageReactiveResponse(material(assignGrassMaterialData), 'grass').mrtNode, null);
  arm('off');
});

test('V09 keeps its reactive MRT out of passes without an MRT, clones included', async () => {
  const { NodeMaterial } = await import('three/webgpu');
  const { keepMrtToPassesWithMrt, setupWithPassMrt } = await import('../../src/editor/stylized/forest/foliageReactive.js');
  const own = { isMrt: true }, foreign = { isMrt: true };
  const material = new NodeMaterial();
  material.mrtNode = own;
  keepMrtToPassesWithMrt(material);
  assert.equal(NodeMaterial.prototype.setup.name, 'setupWithPassMrt');
  const clone = material.clone();
  assert.equal(clone.mrtNode, own, 'a clone shares the marked node');
  const seen = [];
  const wrapped = setupWithPassMrt(function (builder) { seen.push([builder.renderer.getMRT() ? 'pass' : 'none', this.mrtNode]); return 'built'; });
  const build = (target, passMrt) => wrapped.call(target, { renderer: { getMRT: () => passMrt } });
  assert.equal(build(clone, null), 'built');
  build(clone, {});
  build({ mrtNode: foreign }, null);
  assert.deepEqual(seen, [['none', null], ['pass', own], ['none', foreign]]);
  assert.equal(clone.mrtNode, own, 'restored after a pass without MRT');
});
