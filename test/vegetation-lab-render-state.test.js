import test from 'node:test';
import assert from 'node:assert/strict';
import { assertLabShadows, assertLabRenderState } from '../scripts/lib/vegetation-lab-render-state.mjs';
import { refreshVegetationLabShadows, resetVegetationLabHistory, vegetationLabRenderState } from '../src/editor/performance/qa/VegetationLabRenderState.js';

const state = () => ({path:'post-processing',topology:'a',shadows:[{dirty:false,allocated:true,width:1024,height:1024}],
  temporal:{resetCount:4,taaEnabled:true,taaValid:true,ssrEnabled:true,ssrValid:true,reactive:false,atmosphereQuality:'high'}});

test('capture requires unchanged topology and converged history for its own reset', () => {
  assert.doesNotThrow(() => assertLabRenderState(state(),state(),4));
  const changed = state(); changed.temporal.resetCount++;
  assert.throws(() => assertLabRenderState(state(),changed,4));
  const reactive = state(); reactive.temporal.reactive = true;
  assert.throws(() => assertLabRenderState(state(),reactive,4));
  const invalid = state(); invalid.temporal.taaValid = false;
  assert.throws(() => assertLabRenderState(state(),invalid,4));
  assert.throws(() => assertLabRenderState(state(),{...state(),topology:'b'},4));
  const quality = state(); quality.temporal.atmosphereQuality = 'low';
  assert.throws(() => assertLabRenderState(state(),quality,4));
});

test('shadow convergence checks map allocation, dimensions and dirty flag', () => {
  assert.doesNotThrow(() => assertLabShadows(state(),1));
  assert.throws(() => assertLabShadows(state(),2));
  for (const patch of [{dirty:true},{allocated:false},{width:0}]) {
    const current=state(); Object.assign(current.shadows[0],patch);
    assert.throws(() => assertLabShadows(current));
  }
});

test('direct render path does not require inactive post history', () => {
  const direct={path:'direct',topology:null,temporal:null,shadows:[]};
  assert.doesNotThrow(() => assertLabRenderState(direct,direct,null));
  assert.throws(() => assertLabRenderState(direct,direct,4));
});

test('shadow refresh selects cascade owners instead of unused parent map', () => {
  const light=()=>({castShadow:true,shadow:{map:{width:256,height:256},needsUpdate:false}});
  const parent=light(), near=light(), far=light();
  const editor={terrainView:{activeRenderPath:'direct'},stylizedSurface:{skyView:{directional:parent,cascades:{node:{lights:[near,far]}}}}};
  assert.equal(refreshVegetationLabShadows(editor),2);
  assert.equal(parent.shadow.needsUpdate,false);
  assert.equal(near.shadow.needsUpdate,true);
  assert.equal(far.shadow.needsUpdate,true);
  assert.equal(resetVegetationLabHistory(editor),null);
  assert.equal(vegetationLabRenderState(editor).shadows.length,2);
});

test('reset invalidates active history without destroying its resources', () => {
  const history={resetCount:0};
  const post={history,invalidation:{invalidate(reason){assert.equal(reason,'MANUAL_RESET');history.resetCount++;}}};
  const editor={terrainView:{activeRenderPath:'post-processing',postProcessing:post}};
  assert.equal(resetVegetationLabHistory(editor),1);
  assert.equal(post.history,history);
});
