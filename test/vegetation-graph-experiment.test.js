import test from 'node:test';
import assert from 'node:assert/strict';
import { VegetationGraphExperiment, validateVegetationGraphMode } from '../src/editor/performance/qa/VegetationGraphExperiment.js';

function material(foliage = true) {
  const listeners = new Set();
  return { isNodeMaterial: true, foliageTransmissionNode: foliage ? {} : null,
    foliageWrapDiffuseNode: {name:'wrap'}, foliageRimGlowNode: {name:'rim'}, updates:0,
    set needsUpdate(value) { if (value) this.updates++; },
    addEventListener(type, fn) { if (type === 'dispose') listeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'dispose') listeners.delete(fn); },
    dispose() { for (const listener of [...listeners]) listener(); } };
}
const scene = materials => ({ traverse(fn) { for (const mat of materials) fn({isMesh:true,material:mat}); } });

test('structural variants invalidate only affected unique resident foliage materials and restore exact nodes', () => {
  const leaf=material(), trunk=material(false), wrap=leaf.foliageWrapDiffuseNode, rim=leaf.foliageRimGlowNode;
  const experiment=new VegetationGraphExperiment(), world=scene([leaf,leaf,trunk]);
  const state=experiment.setMode(world,'no-wrap');
  assert.equal(state.affectedMaterials,1);
  assert.equal(leaf.foliageWrapDiffuseNode,null);
  assert.equal(leaf.foliageRimGlowNode,rim);
  assert.equal(leaf.updates,1);
  assert.equal(trunk.updates,0);
  experiment.sync(world);
  assert.deepEqual(experiment.state(),state);
  experiment.setMode(world,'no-rim');
  assert.equal(leaf.foliageWrapDiffuseNode,wrap);
  assert.equal(leaf.foliageRimGlowNode,null);
  experiment.restore();
  assert.equal(leaf.foliageWrapDiffuseNode,wrap);
  assert.equal(leaf.foliageRimGlowNode,rim);
  assert.equal(experiment.state().mode,'baseline');
  assert.equal(experiment.state().affectedMaterials,0);
});

test('late and removed materials change graph generation and disposal restores original references',()=>{
  const leaf=material(), next=material(), original=leaf.foliageRimGlowNode;
  const experiment=new VegetationGraphExperiment(), list=[leaf], world=scene(list);
  const before=experiment.setMode(world,'no-rim');
  list.push(next);
  experiment.sync(world);
  assert.ok(experiment.state().generation>before.generation);
  assert.equal(next.foliageRimGlowNode,null);
  list.shift();
  experiment.sync(world);
  assert.equal(leaf.foliageRimGlowNode,original);
  const updates=next.updates;
  next.dispose();
  assert.equal(experiment.state().affectedMaterials,0);
  assert.equal(next.foliageRimGlowNode.name,'rim');
  assert.equal(next.updates,updates);
});

test('invalid graph modes never mutate materials',()=>{
  const leaf=material(), experiment=new VegetationGraphExperiment();
  assert.throws(()=>experiment.setMode(scene([leaf]),'__proto__'));
  assert.equal(leaf.updates,0);
  assert.equal(validateVegetationGraphMode(undefined),'baseline');
});
