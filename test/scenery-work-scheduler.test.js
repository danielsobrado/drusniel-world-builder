import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENERY_WORK_ORDER, SceneryWorkScheduler, createSceneryConsumers } from '../src/editor/stylized/SceneryWorkScheduler.js';
test('every runnable consumer receives its first turn within one rotation on the same allowance',()=>{
 const scheduler=new SceneryWorkScheduler(),seen=[];let spent=false;
 const consumers=Object.fromEntries(SCENERY_WORK_ORDER.map(name=>[name,{pending:()=>true,run:()=>{seen.push(name);spent=true;}}]));
 for(let frame=0;frame<SCENERY_WORK_ORDER.length;frame++){spent=false;scheduler.beginFrame(consumers,()=>spent);}
 assert.deepEqual(seen,SCENERY_WORK_ORDER);
});
test('blocked consumers and exhausted budget do not impede other turns',()=>{
 const scheduler=new SceneryWorkScheduler(),seen=[];
 const consumers={meadow:{pending:()=>true,blocked:()=>true,run:()=>assert.fail()},bush:{pending:()=>true,run:()=>seen.push('bush')}};
 scheduler.beginFrame(consumers,()=>false);assert.deepEqual(seen,['bush']);
 scheduler.beginFrame(consumers,()=>true);assert.deepEqual(seen,['bush']);
});

test('the early pass uses remaining shared time across several ready consumers',()=>{
 const scheduler=new SceneryWorkScheduler(),seen=[];let remaining=1.2;
 const consumers=Object.fromEntries(SCENERY_WORK_ORDER.map(name=>[name,{
  pending:()=>true,run:()=>{seen.push(name);remaining-=.4;},
 }]));
 scheduler.beginFrame(consumers,()=>remaining<1e-9);
 assert.deepEqual(seen,SCENERY_WORK_ORDER.slice(0,3),'a cheap first consumer cannot strand the rest of the allowance');
 assert.ok(Math.abs(remaining)<1e-9);
});

test('far terrain takes a fair turn and stops once it is built',()=>{
 let ready=false,updates=0;
 const gate=()=>false;
 const surface={shouldYieldWork:gate,detailViews:[],flowerBuildQueue:{size:0},
  terrainView:{macroFarTerrain:{getPreparationStatus:()=>({ready}),update:yieldWork=>{assert.equal(yieldWork,gate);updates++;ready=true;}}}};
 const {farTerrain}=createSceneryConsumers(surface);
 assert.ok(SCENERY_WORK_ORDER.includes('farTerrain'));
 assert.equal(farTerrain.pending(),true);
 farTerrain.run();
 assert.equal(updates,1);
 assert.equal(farTerrain.pending(),false);
 assert.equal(createSceneryConsumers({terrainView:{}}).farTerrain.pending(),false);
});
