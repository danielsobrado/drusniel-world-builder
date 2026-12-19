import test from 'node:test';
import assert from 'node:assert/strict';
import { ExactVisualCache, exactVisualKey, encodeVisualBytes, decodeVisualBytes } from '../src/editor/performance/qa/ExactVisualCache.js';
import { cachedCanopyGrid } from '../src/editor/stylized/forest/CanopyVisibilityLabCache.js';
import { wscLabConfigIdentity, prepareWscLabBuild, rememberWscLabBuild } from '../src/editor/stylized/groundContact/WscLabCache.js';

test('exact keys distinguish typed bytes and retain canonical object order', () => {
  const a = new Float64Array([1, -0, Infinity]);
  assert.equal(exactVisualKey('test',{a,b:2}),exactVisualKey('test',{b:2,a}));
  assert.notEqual(exactVisualKey('test',a),exactVisualKey('test',new Float64Array([1,0,Infinity])));
  assert.notEqual(exactVisualKey('test',a),exactVisualKey('test',new Uint8Array(a.buffer)));
  assert.deepEqual(decodeVisualBytes(encodeVisualBytes(a),Float64Array,3),a);
  assert.throws(()=>decodeVisualBytes('AAAA',Float64Array,3));
});

test('exact cache bounds storage including keys and evicts least recently used', () => {
  const cache=new ExactVisualCache({maxEntries:2,maxBytes:1024});
  cache.put('a','1'); cache.put('b','2'); cache.get('a'); cache.put('c','3');
  assert.equal(cache.get('b'),null);
  assert.equal(cache.get('a'),'1');
  assert.equal(cache.put('x'.repeat(1024),'4'),false);
  cache.reject('a');
  assert.equal(cache.get('a'),null);
  assert.equal(cache.export().stats.rejected,1);
});

test('canopy cache reuses grid only for identical geometry and bake settings', () => {
  globalThis.__vegetationExactCache={canopy:{maxEntries:8,maxBytes:65536}};
  try {
    const attribute={array:new Float32Array([0,0,0,1,0,0,0,1,0]),itemSize:3,count:3,normalized:false};
    const leaves=[{geometry:{index:null,getAttribute:()=>attribute,boundingBox:{
      min:{toArray:()=>[0,0,0]},max:{toArray:()=>[1,1,0]}}}}];
    let builds=0;
    const bake=()=>{builds++;return new Float32Array(8).fill(0.5);};
    cachedCanopyGrid(leaves,2,1,bake);
    assert.deepEqual(cachedCanopyGrid(leaves,2,1,bake),new Float32Array(8).fill(0.5));
    assert.equal(builds,1);
    attribute.array[0]=0.1;
    cachedCanopyGrid(leaves,2,1,bake);
    cachedCanopyGrid(leaves,2,2,bake);
    assert.equal(builds,3);
  } finally {delete globalThis.__vegetationExactCache;}
});

test('WSC cache restores exact window only for matching input buffers', () => {
  globalThis.__vegetationExactCache={wsc:{maxEntries:8,maxBytes:65536}};
  try {
    const slot={descriptor:{chunkX:0,chunkZ:0,originCellX:0,originCellZ:0},
      page:{heights:new Float32Array([1,2,3,4]),tiles:new Uint8Array([1])}};
    const slotsByChunk=new Map([['0:0',slot]]);
    const field={resolution:2,span:2,labConfigIdentity:wscLabConfigIdentity({soil:1}),
      worldNoisePixels:new Uint8Array([1]),worldNoiseVersion:1,slotsByChunk,
      texelHeights:new Float64Array(4).fill(1.25),buildGeo:new Uint16Array(16).fill(2),
      buildBase:new Uint8Array(16).fill(3),buildEco:new Uint8Array(16).fill(4)};
    const job=()=>({centerX:0,centerZ:0,baseHeight:1,noiseVersion:1,slotsByChunk,
      signatures:new Map([['0:0','stable']]),row:0,reused:0});
    const first=job();prepareWscLabBuild(field,first,1,1);rememberWscLabBuild(field,first);
    field.buildEco.fill(0);
    const warm=job();prepareWscLabBuild(field,warm,1,1);
    assert.equal(warm.labHit,true);
    assert.equal(warm.row,2);
    assert.deepEqual(field.buildEco,new Uint8Array(16).fill(4));
    slot.page.heights[0]=1.01;
    const edited=job();prepareWscLabBuild(field,edited,1,1);
    assert.equal(edited.labHit,undefined);
    edited.signatures.set('0:0','#stale');
    rememberWscLabBuild(field,edited);
    assert.equal(globalThis.__vegetationExactCache.wsc.cache.export().entries.length,1);
  } finally {delete globalThis.__vegetationExactCache;}
});

test('WSC lab hits restore canopy bytes and isolate seasonal palettes and live soil controls', t => {
  globalThis.__vegetationExactCache = { wsc: { maxEntries: 8, maxBytes: 65536 } };
  t.after(() => { delete globalThis.__vegetationExactCache; });
  const slotsByChunk = new Map();
  const field = { resolution: 2, span: 2, labConfigIdentity: wscLabConfigIdentity({ soil: 2 }),
    worldNoisePixels: new Uint8Array([5]), worldNoiseVersion: 1, slotsByChunk,
    texelHeights: new Float64Array(4), buildGeo: new Uint16Array(16),
    buildBase: new Uint8Array(16), buildEco: new Uint8Array(16),
    soilGround: { plantShare: 0.1 }, canopy: { palette: { bytes: new Uint8Array([1, 2, 3]) }, build: new Uint8Array(16).fill(13) } };
  function prepare() {
    const job = { centerX: 0, centerZ: 0, baseHeight: 0, noiseVersion: 1, slotsByChunk, signatures: new Map() };
    prepareWscLabBuild(field, job, 1, 1);
    return job;
  }
  rememberWscLabBuild(field, prepare());
  field.canopy.build.fill(0);
  assert.equal(prepare().labHit, true);
  assert.ok(field.canopy.build.every(byte => byte === 13));
  field.canopy.palette.bytes[0]++;
  assert.ok(!prepare().labHit);
  field.canopy.palette.bytes[0]--;
  field.soilGround.plantShare = 0.2;
  assert.ok(!prepare().labHit);
});
