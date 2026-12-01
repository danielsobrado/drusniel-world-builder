import test from 'node:test';
import assert from 'node:assert/strict';
import { TreeCandidateLabCache, treeCandidateCacheIdentity } from '../src/editor/stylized/forest/TreeCandidateLabCache.js';

class ProceduralWorldGenerator {}
const store = () => ({
  terrainView: {worldStore: {generator: new ProceduralWorldGenerator(), revision: 0,
    toDocument() {return {world:{generator:{seed:12}}, chunks:[], savedAt: new Date().toISOString()};}}},
  revisionTracker:{revision:0}, editStore:{revision:0}, speciesRegistry:{signature:'species'},
  forestField:{signature:'forest'}, pathClearance:{signature:'path'}, prototypeCount:2, config:{trees:{}},
});
const context = {signature:'chunk',blockers:[{x:3,z:4,radius:1}]};
const candidate = {stableId:'tree:0:0:0',ownerChunkX:0,ownerChunkZ:0,index:0,x:1,z:-1,height:2,
  scale:1,rotationY:0,radius:0.5,priority:0.1,prototypeIndex:0,habitatFlags:{edge:true}};
const counters = {evaluated:8,rejectedHabitat:3,rejectedEdits:1};
const record = (cache, c = context, generated = [candidate]) => cache.remember(0,0,c,10,generated,counters);

test('candidate cache reuses completed generation but checks exact blockers and revisions', () => {
  const owner = store();
  const first = new TreeCandidateLabCache(owner,{entries:[],maxEntries:2});
  record(first);
  const reopened = new TreeCandidateLabCache(owner,{entries:JSON.parse(JSON.stringify(first.export().entries)),maxEntries:2});
  const hit = reopened.get(0,0,context,10);
  assert.deepEqual(hit.generated,[candidate]);
  assert.ok(Object.isFrozen(hit.generated[0].habitatFlags));
  assert.equal(reopened.get(0,0,{...context,blockers:[{x:3.00001,z:4,radius:1}]},10),null);
  owner.revisionTracker.revision++;
  assert.equal(reopened.get(0,0,context,10),null);
  assert.equal(reopened.export().stats.invalidated,true);
  assert.equal(reopened.export().entries.length,0);
});

test('invalid candidates and non-JSON values are not cached; empty results are cached', () => {
  const cache = new TreeCandidateLabCache(store(),{entries:[],maxEntries:1});
  record(cache,context,[{...candidate,prototypeIndex:9}]);
  record(cache,context,[{...candidate,scale:NaN}]);
  record(cache,context,[{...candidate,other:undefined}]);
  assert.equal(cache.export().stats.rejected,3);
  record(cache,context,[]);
  assert.deepEqual(cache.get(0,0,context,10).generated,[]);
  record(cache,{...context,signature:'next'});
  assert.equal(cache.export().entries.length,1);
  assert.equal(cache.get(0,0,context,10),null);
});

test('world identity omits save timestamp and includes config and source world', () => {
  const owner = store();
  const first = treeCandidateCacheIdentity(owner);
  assert.ok(first);
  assert.equal(treeCandidateCacheIdentity(owner),first);
  owner.config.trees.perChunk=20;
  assert.notEqual(treeCandidateCacheIdentity(owner),first);
  owner.terrainView.worldStore.generator={};
  assert.equal(treeCandidateCacheIdentity(owner),null);
});

test('candidate cache bounds encoded bytes and owns a detached immutable copy', () => {
  const owner=store();
  const entry={...candidate,habitatFlags:{edge:true}};
  const cache=new TreeCandidateLabCache(owner,{entries:[],maxEntries:5,maxBytes:2048});
  record(cache,context,[entry]);
  entry.habitatFlags.edge=false;
  assert.equal(cache.get(0,0,context,10).generated[0].habitatFlags.edge,true);
  assert.equal(Object.isFrozen(entry.habitatFlags),false);
  const initial=cache.export();
  assert.ok(initial.stats.encodedBudgetBytes>0);
  record(cache,context,[{...candidate,extra:'x'.repeat(2048)}]);
  assert.deepEqual(cache.export().entries,initial.entries);
  assert.equal(cache.export().stats.rejected,1);
  for(let i=0;i<20;i++)record(cache,{...context,signature:String(i)});
  assert.ok(cache.export().stats.encodedBudgetBytes<=2048);
  assert.ok(cache.export().stats.evictions>0);
  owner.revisionTracker.revision++;
  assert.equal(cache.export().stats.encodedBudgetBytes,0);
});
