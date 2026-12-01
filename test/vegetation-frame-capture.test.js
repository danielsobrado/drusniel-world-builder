import test from 'node:test';
import assert from 'node:assert/strict';
import { VegetationFrameCapture } from '../src/editor/performance/qa/VegetationFrameCapture.js';

const read=()=>({canvas:{width:4,height:2,toBlob(callback){callback(new Blob([new Uint8Array([1,2,3])],{type:'image/png'}));}},
  queue:{onSubmittedWorkDone:async()=>{}},state:{ready:true}});

test('capture snapshots exactly the requested frame and records its state',async()=>{
  const capture=new VegetationFrameCapture();
  let reads=0;
  const pending=capture.arm({serial:10,frames:3,timeoutMs:1000,read:()=>{reads++;return read();}});
  capture.afterFrame(11,100);
  capture.afterFrame(12,110);
  assert.equal(reads,0);
  capture.afterFrame(13,120);
  capture.afterFrame(14,130);
  const result=await pending;
  assert.equal(reads,1);
  assert.equal(result.serial,13);
  assert.equal(result.timestamp,120);
  assert.equal(result.png,'AQID');
  assert.deepEqual(result.state,{ready:true});
  assert.equal(capture.pending,null);
});

test('missed, cancelled and timed out captures fail without publishing a later frame',async()=>{
  const capture=new VegetationFrameCapture();
  let pending=capture.arm({serial:10,frames:1,timeoutMs:1000,read});
  capture.afterFrame(12,0);
  await assert.rejects(pending,/missed/);
  pending=capture.arm({serial:12,frames:1,timeoutMs:1000,read});
  capture.cancel();
  await assert.rejects(pending,/cancelled/);
  pending=capture.arm({serial:12,frames:1,timeoutMs:5,read});
  await assert.rejects(pending,/timed out/);
});

test('does not allow overlapping capture or missing GPU queue',async()=>{
  const capture=new VegetationFrameCapture();
  const options={serial:0,frames:1,timeoutMs:1000,read:()=>({...read(),queue:null})};
  const pending=capture.arm(options);
  assert.throws(()=>capture.arm(options),/already pending/);
  capture.afterFrame(1,0);
  await assert.rejects(pending,/unavailable/);
});
