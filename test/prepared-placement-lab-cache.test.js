import test from 'node:test';
import assert from 'node:assert/strict';
import { packSampleTable, createSampleLookup, sampleTableBuffers } from '../src/editor/world/PreparedSampleTable.js';
import { encodePreparedPlacement, decodePreparedPlacement } from '../src/editor/world/PreparedPlacementLabCodec.js';
import { PreparedPlacementLabCache } from '../src/editor/world/PreparedPlacementLabCache.js';
import { TerrainBakeRecords } from '../scripts/lib/vegetation-lab-terrain-cache.mjs';

const request = () => ({ chunkX: 2, chunkZ: -1, chunkSize: 2, generator: {seed: 17},
  placementSamplingConfig: { targets: [{label:'water',maxCells:1,targetTileId:0}],
    ecology:{trees:{habitat:{enabled:true}}},tileOverrides:[],heightOverrides:[] } });
function fixture() {
  const tiles = new Uint8Array([1,2,3,4]);
  const canonicalHeights = new Float64Array(9).fill(1.123456789123);
  const fields = {water:{size:6,margin:2,originX:4,originZ:-2,distances:new Float32Array(36).fill(1.414213562)}};
  const forestSamples = packSampleTable(new Map([
    ['4:2',{patchId:'grove',waterDistance:Infinity,suitability:0.45}],
    ['5:2',{patchId:null,waterDistance:2,suitability:0}],
  ]));
  const rockNodes = packSampleTable(new Map([['0:0',{slope:0.123456789,weight:0.5}]]));
  const arrayBytes = tiles.byteLength + canonicalHeights.byteLength + fields.water.distances.byteLength +
    [...sampleTableBuffers(forestSamples),...sampleTableBuffers(rockNodes)].reduce((sum,buffer)=>sum+buffer.byteLength,0);
  return {chunkX:2,chunkZ:-1,originX:4,originZ:-2,tiles,canonicalHeights,fields,forestSamples,rockNodes,arrayBytes};
}

test('worker placement page restores exact terrain and sample bytes including infinite distance', () => {
  const original=fixture(), restored=decodePreparedPlacement(encodePreparedPlacement(original),request());
  assert.deepEqual(restored,original);
  assert.equal(createSampleLookup(restored.forestSamples).get('4:2').waterDistance,Infinity);
  assert.equal(createSampleLookup(restored.forestSamples).get('5:2').patchId,null);
  assert.notEqual(restored.canonicalHeights,original.canonicalHeights);
});

test('rejects incompatible coordinates, missing field bytes and ecology tables', () => {
  const req=request(), raw=JSON.parse(encodePreparedPlacement(fixture()));
  assert.throws(()=>decodePreparedPlacement(JSON.stringify({...raw,chunkX:3}),req));
  assert.throws(()=>decodePreparedPlacement(JSON.stringify({...raw,fields:{water:'AAAA'}}),req));
  assert.throws(()=>decodePreparedPlacement(JSON.stringify({...raw,forestSamples:null}),req));
});

test('warm lookup skips worker and exact override changes cause a miss', async () => {
  const records=new TerrainBakeRecords({maxEntries:8,maxBytes:65536},[],value=>typeof value==='string');
  const transport=async m=>m.operation==='get'?records.get(m.key):records.put(m.key,m.record);
  const cache=new PreparedPlacementLabCache(transport), req=request();
  let builds=0;
  const bake=async()=>{builds++;return fixture();};
  await cache.build(req,bake,()=>true);
  assert.deepEqual(await cache.build(req,bake,()=>true),fixture());
  assert.equal(builds,1);
  assert.equal(cache.stats.hits,1);
  req.placementSamplingConfig.heightOverrides.push(['4:-2',3]);
  await cache.build(req,bake,()=>true);
  assert.equal(builds,2);
});

test('superseded lookup neither publishes nor starts an obsolete worker', async () => {
  let active=true;
  const cache=new PreparedPlacementLabCache(async()=>{active=false;return encodePreparedPlacement(fixture());});
  await assert.rejects(cache.build(request(),async()=>{assert.fail('obsolete worker');},()=>active),
    error=>error.cancelled===true);
  assert.equal(cache.stats.hits,0);
});

test('transport errors fall back and worker failures remain visible', async () => {
  const cache=new PreparedPlacementLabCache(async()=>{throw new Error('offline');});
  assert.deepEqual(await cache.build(request(),async()=>fixture(),()=>true),fixture());
  await assert.rejects(cache.build(request(),async()=>{throw new Error('worker failed');},()=>true),/worker failed/);
});
