import assert from 'node:assert/strict';
import test from 'node:test';
import { REVISION } from 'three/webgpu';
import { classifyPipelineCreation } from '../src/render/RendererCreationDiagnostics.js';
import { isPreparingDraws, withPreparationFrame } from '../src/render/preparation/DrawPreparation.js';

test('preparation adapters are pinned to the Three revision they patch', () => {
  // AsyncRenderPipelines, withPreparationFrame and the staged uploads reach into r187 internals.
  // On an upgrade, re-check them (and whether compileAsync now prepares shadow pipelines) before moving this pin.
  assert.equal(REVISION, '187');
});

test('only a pipeline compiled synchronously outside preparation is a miss', () => {
  const object = {}, material = {};
  object.material = material;
  const preparation = { settings: { enabled: true }, preparedVariants: new WeakMap([[object, new WeakSet([material])]]),
    bypassedVariants: new WeakMap(), pending: new Set() };
  assert.equal(classifyPipelineCreation({ promises: [], preparing: false, object, preparation }).kind, 'async');
  assert.equal(classifyPipelineCreation({ promises: null, preparing: true, object, preparation }).kind, 'preparationSync');
  assert.deepEqual(classifyPipelineCreation({ promises: null, preparing: false, object, preparation }),
    { kind: 'gameplaySync', reason: 'preparedElsewhere' });
  const other = { material: {} };
  assert.equal(classifyPipelineCreation({ promises: null, preparing: false, object: other, preparation }).reason, 'unrequested');
  preparation.pending.add(other);
  assert.equal(classifyPipelineCreation({ promises: null, preparing: false, object: other, preparation }).reason, 'late');
  assert.equal(classifyPipelineCreation({ promises: null, preparing: false, object, preparation: null }).reason, 'preparationOff');
});

test('preparation depth covers the render and unwinds on throw', () => {
  assert.ok(!isPreparingDraws());
  assert.ok(withPreparationFrame({}, null, () => isPreparingDraws()));
  assert.throws(() => withPreparationFrame({}, null, () => { throw new Error('x'); }));
  assert.ok(!isPreparingDraws());
});
