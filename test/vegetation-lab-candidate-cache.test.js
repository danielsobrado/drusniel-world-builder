import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { candidateCacheNamespace, readCandidateCache, writeCandidateCache } from '../scripts/lib/vegetation-lab-candidate-cache.mjs';

const budget={maxEntries:2,maxBytes:4096};
const snapshot={sourceSha:'a'.repeat(40),sourceSnapshot:{frozen:true,sha256:'b'.repeat(64)}};

test('namespace requires frozen source and changes with source or world inputs', () => {
  const key = candidateCacheNamespace(snapshot,'world');
  assert.equal(key.length,64);
  assert.equal(candidateCacheNamespace({sourceSha:snapshot.sourceSha},'world'),null);
  assert.notEqual(candidateCacheNamespace(snapshot,'world-2'),key);
  assert.notEqual(candidateCacheNamespace({...snapshot,sourceSha:'c'.repeat(40)},'world'),key);
});

test('persistent candidate cache bounds entries and rejects corruption or changed namespace', async () => {
  const dir=await mkdtemp(path.join(tmpdir(),'vegetation-cache-'));
  const key=candidateCacheNamespace(snapshot,'world');
  try {
    assert.equal((await readCandidateCache(dir,key,budget)).status,'missing');
    const entries=[['first',{}],['second',{}],['last',{}]];
    const saved=await writeCandidateCache(dir,key,entries,budget);
    assert.equal(saved.entries,2);
    assert.deepEqual((await readCandidateCache(dir,key,budget)).entries,entries.slice(1));
    assert.equal((await readCandidateCache(dir,'other',budget)).status,'dependency-miss');
    const filename=path.join(dir,'tree-candidates-v1.json');
    const body=JSON.parse(await readFile(filename,'utf8'));
    body.payload.entries.push(['tampered',{}]);
    await writeFile(filename,JSON.stringify(body));
    assert.equal((await readCandidateCache(dir,key,budget)).status,'corrupt');
    await writeCandidateCache(dir,key,[['large','x'.repeat(8000)]],budget);
    assert.deepEqual((await readCandidateCache(dir,key,budget)).entries,[]);
  } finally {await rm(dir,{recursive:true,force:true});}
});
