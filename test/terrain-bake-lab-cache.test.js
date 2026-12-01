import test from 'node:test';
import assert from 'node:assert/strict';
import { TerrainBakeLabCache, terrainBakeLabKey, encodeTerrainBake, decodeTerrainBake } from '../src/editor/materials/TerrainBakeLabCache.js';
import { TerrainBakeRecords } from '../scripts/lib/vegetation-lab-terrain-cache.mjs';

const request = () => ({
  descriptor: {quality:'low',chunkX:1,chunkZ:2,recipe:'a',revisions:{height:0}},
  config: {qualityTiers:{low:{resolution:2}}},
  source: {heights:new Float32Array([1,2,3,4]),padded:{heights:new Float32Array([5,6])},
    waterHaloPixels:new Uint8Array([1,0]),canopyPixels:new Uint8Array([0,1])},
  chunkSize:2,tileSize:1,worldSeed:7,materialStyle:{forestColor:'#334455'},
});
const result = req => {
  const channels={macroTint:new Uint8Array(16).fill(17),terrainShape:new Uint16Array(8).fill(31744),
    materialWeights:new Uint8Array(16).fill(20),wetnessShoreline:new Uint8Array(8),
    farColor:new Uint8Array(16),farNormal:new Int8Array(8).fill(-127),canopyWater:new Uint8Array(8)};
  return {value:{descriptor:req.descriptor,resolution:2,channels,durationMs:10},
    byteLength:Object.values(channels).reduce((sum,value)=>sum+value.byteLength,0)};
};

test('key includes exact typed input bytes, descriptor, source and config', async () => {
  const req=request(), key=await terrainBakeLabKey(req);
  assert.equal(key.length,64);
  assert.equal(await terrainBakeLabKey(Object.fromEntries(Object.entries(req).reverse())),key);
  for (const edit of [
    r=>{r.source.heights[0]+=.01;}, r=>{r.source.padded.heights[0]++;},
    r=>{r.source.waterHaloPixels[0]++;}, r=>{r.source.canopyPixels[0]++;},
    r=>{r.config.qualityTiers.low.resolution++;}, r=>{r.descriptor.revisions.height++;},
    r=>{r.materialStyle.forestColor='#ffffff';}, r=>{r.worldSeed++;},
  ]) {
    const changed=request(); edit(changed);
    assert.notEqual(await terrainBakeLabKey(changed),key);
  }
});

test('all seven typed channels round trip without changing bytes or ownership', () => {
  const req=request(), original=result(req), record=encodeTerrainBake(original,2);
  const decoded=decodeTerrainBake(record,req);
  assert.deepEqual(decoded.value.channels,original.value.channels);
  assert.equal(decoded.byteLength,original.byteLength);
  assert.equal(decoded.value.descriptor,req.descriptor);
  assert.notEqual(decoded.value.channels.farNormal,original.value.channels.farNormal);
  assert.throws(()=>decodeTerrainBake({...record,farNormal:'AAAA'},req));
  assert.throws(()=>encodeTerrainBake(original,3));
});

test('cold build stores, warm hit bypasses baker, changed source and corrupt channels rebuild', async () => {
  const records=new TerrainBakeRecords({maxEntries:4,maxBytes:8192});
  const transport=async m=>m.operation==='get'?records.get(m.key):records.put(m.key,m.record);
  const req=request(), cache=new TerrainBakeLabCache(transport);
  let builds=0;
  const bake=async()=>{builds++;return result(req);};
  await cache.build(req,bake);
  const warm=await cache.build(req,bake);
  assert.equal(builds,1);
  assert.deepEqual(warm.value.channels,result(req).value.channels);
  assert.equal(cache.stats.hits,1);
  const key=await terrainBakeLabKey(req);
  records.put(key,{...records.get(key),farNormal:'AAAA'});
  await cache.build(req,bake);
  assert.equal(builds,2);
  assert.equal(cache.stats.rejected,1);
  req.source.heights[0]++;
  await cache.build(req,bake);
  assert.equal(builds,3);
  cache.dispose();
  await cache.build(req,bake);
  assert.equal(builds,4);
});

test('cache transport failure never prevents normal terrain baking', async () => {
  const cache=new TerrainBakeLabCache(async()=>{throw new Error('offline');});
  const req=request();
  const original=result(req);
  assert.equal(await cache.build(req,async()=>original),original);
  assert.ok(cache.stats.errors>0);
  await assert.rejects(cache.build(req,async()=>{throw new Error('baker failed');}),/baker failed/);
});

test('host records enforce byte and entry bounds and touch LRU on read', () => {
  const records=new TerrainBakeRecords({maxEntries:2,maxBytes:4096});
  const record=encodeTerrainBake(result(request()),2);
  const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64);
  assert.equal(records.put(a,record),true);
  records.put(b,record); records.get(a); records.put(c,record);
  assert.equal(records.get(b),null);
  assert.equal(records.evictions,1);
  assert.equal(records.put('invalid',record),false);
  assert.equal(records.put(b,{...record,macroTint:'x'.repeat(5000)}),false);
  assert.ok(records.bytes<=4096);
});
