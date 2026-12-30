import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { moduleText, OUTPUT } from '../scripts/generate-workshop-version.mjs';
import { CACHE_DOMAINS } from '../src/cache/DerivedCacheKey.js';
import { IndexedDbDerivedCacheStore } from '../src/cache/IndexedDbDerivedCacheStore.js';
import { SETTLEMENT_BUILDINGS, buildingRecipe } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { settlementGenerator } from '../src/editor/world/settlements/view/settlementGenerator.js';
import { createLabMeshStore } from '../src/labs/LabMeshStore.js';
import { labCacheKey } from '../src/labs/labCacheKey.js';
import { runLabJob } from '../src/labs/runLabJob.js';
import { createFakeIndexedDb } from './helpers/fakeIndexedDb.js';

const MIB = 2 ** 20, LEVELS = ['near', 'far'];
const STYLE = { key: 'granite-slate', style: 'granite', topStyle: 'slate', finishes: ['limewash'] };
const settings = { databaseName: 'test', maxBytes: 448 * MIB, highWatermark: 0.9, lowWatermark: 0.75, domainBytes: 192 * MIB, maxRecordBytes: 32 * MIB, compression: 'auto' };

/** What a lane does with a job, with the store of its writer. */
function laneOver(indexedDB, extra = {}) {
  const store = createLabMeshStore({ ...settings, ...extra }, { indexedDB, storage: null });
  return async (input) => {
    const job = await runLabJob({ lab: 'workshop', input, levels: LEVELS }, { store });
    await job.keep();
    return job;
  };
}

test('a stored mesh is the generated one bit for bit, for each kind of building', async () => {
  const kinds = new Map();
  for (const kind of Object.keys(SETTLEMENT_BUILDINGS)) {
    const { archetype } = buildingRecipe(STYLE, kind, 0);
    if (archetype !== 'authored' && !kinds.has(archetype)) kinds.set(archetype, kind);
  }
  assert.ok(kinds.size >= 4, [...kinds.keys()].join());
  const build = laneOver(createFakeIndexedDb());
  for (const [archetype, kind] of kinds) {
    const input = { style: STYLE, kind, variant: 0, architecture: null };
    const fresh = await build(input), again = await build(structuredClone(input));
    assert.deepEqual([fresh.hit, again.hit], [false, true], archetype);
    assert.deepEqual(again.meshes, fresh.meshes, archetype);
    assert.equal(again.meshes[0].meta.archetype, archetype);
    const buffers = again.meshes.flatMap(({ parts }) => parts.flatMap(({ attributes, index }) => [...Object.values(attributes).map(({ array }) => array.buffer), ...(index ? [index.buffer] : [])]));
    assert.equal(new Set(buffers).size, buffers.length, 'every array can be transferred alone');
  }
});

test('the key follows the finished recipe, the levels and the version, and nothing else', async () => {
  const key = async (input, generator = settlementGenerator, levels = LEVELS) => (await labCacheKey(generator, generator.normalize(input), { levels })).id;
  const plain = { style: STYLE, kind: 'house', variant: 0 }, name = await key(plain);
  assert.equal(await key({ variant: 0, kind: 'house', style: { ...STYLE, unused: 'by any recipe' }, architecture: null }), name);
  for (const other of [{ ...plain, variant: 1 }, { ...plain, style: { ...STYLE, topStyle: 'thatch' } }]) assert.notEqual(await key(other), name);
  assert.notEqual(await key(plain, settlementGenerator, ['near']), name);
  assert.notEqual(await key(plain, { ...settlementGenerator, generatorVersion: 'older' }), name);
  assert.throws(() => settlementGenerator.normalize({ style: STYLE, kind: 'cathedral', variant: 0 }), { code: 'invalid_recipe', lab: 'workshop' });
});

test('loose stones are built and never stored', async () => {
  const indexedDB = createFakeIndexedDb(), build = laneOver(indexedDB);
  const [near] = (await build({ style: STYLE, kind: 'boulder', variant: 0 })).meshes;
  assert.deepEqual(Object.keys(near.parts[0].attributes), ['position', 'normal', 'color', 'uv']);
  assert.equal((await build({ style: STYLE, kind: 'boulder', variant: 0 })).hit, false);
  assert.equal(indexedDB.getBlobPutCount(), 0);
});

test('a full disk and a damaged record cost a build, never a building', async () => {
  const input = { style: STYLE, kind: 'barrels', variant: 0 }, { warn } = console;
  console.warn = () => {};
  try {
    const full = laneOver(createFakeIndexedDb({ failQuotaOnPut: true }));
    for (let visit = 0; visit < 2; visit += 1) assert.ok((await full(input)).meshes[0].triangles > 0);
    const indexedDB = createFakeIndexedDb(), build = laneOver(indexedDB), { meshes } = await build(input);
    for (const blob of indexedDB.getRawStore('test', 'blobs').values()) blob.bytes[blob.bytes.length - 1] ^= 255;
    const repaired = await build(input);
    assert.equal(repaired.hit, false);
    assert.deepEqual(repaired.meshes, meshes);
    assert.equal((await build(input)).hit, true);
    const small = laneOver(createFakeIndexedDb(), { maxRecordBytes: 2000 });
    for (let visit = 0; visit < 2; visit += 1) assert.equal((await small(input)).hit, false, 'over the limit of a record: built each time');
    assert.equal(createLabMeshStore(settings, { indexedDB: null }), null, 'no storage, no store');
  } finally { console.warn = warn; }
});

test('a domain over its limit makes room among its own, and only then does everybody', async () => {
  const { LAB_MESH, TERRAIN_PAGE } = CACHE_DOMAINS, indexedDB = createFakeIndexedDb();
  const open = (domainMaxBytes) => new IndexedDbDerivedCacheStore({ indexedDB, storage: null, databaseName: 'limits', maxBytes: 1000, highWatermark: 1, lowWatermark: 0.8, domainMaxBytes });
  // The main thread knows no limit of its own, yet has to keep the totals of both.
  const main = open(), lab = open({ [LAB_MESH]: 300 }), { now } = Date;
  let time = 1;
  Date.now = () => (time += 1);
  try {
    const put = (store, name, bytes, domain) => store.put(name, new Uint8Array(bytes), { domain });
    await put(main, 't1', 400, TERRAIN_PAGE);
    for (const name of ['m1', 'm2', 'm3']) await put(lab, name, 100, LAB_MESH);
    await put(main, 't2', 100, TERRAIN_PAGE);
    assert.equal((await put(lab, 'm4', 100, LAB_MESH)).evictedCount, 2, 'down to four fifths of its limit');
    const held = () => [...indexedDB.getRawStore('limits', 'blobs').keys()].sort();
    assert.deepEqual(held(), ['m3', 'm4', 't1', 't2']);
    assert.deepEqual(indexedDB.getRawStore('limits', 'meta').get('__ddc_totals__'), { key: '__ddc_totals__', totalBytes: 700, domainBytes: { [LAB_MESH]: 200, [TERRAIN_PAGE]: 500 } });
    assert.equal((await put(lab, 'huge', 301, LAB_MESH)).stored, false);
    await put(main, 't3', 350, TERRAIN_PAGE);
    assert.deepEqual(held(), ['m3', 'm4', 't2', 't3'], 'the oldest of all goes when all is full');
    await main.delete('m3');
    assert.deepEqual(indexedDB.getRawStore('limits', 'meta').get('__ddc_totals__').domainBytes, { [LAB_MESH]: 100, [TERRAIN_PAGE]: 450 });
    // A record from before domains were counted is counted anew.
    indexedDB.getRawStore('limits', 'meta').set('__ddc_totals__', { key: '__ddc_totals__', totalBytes: 550 });
    await put(lab, 'm5', 100, LAB_MESH);
    assert.deepEqual(indexedDB.getRawStore('limits', 'meta').get('__ddc_totals__').domainBytes, { [LAB_MESH]: 200, [TERRAIN_PAGE]: 450 });
  } finally { Date.now = now; }
});

test('the version of the generator is that of its source', () => {
  assert.equal(readFileSync(OUTPUT, 'utf8').replaceAll('\r\n', '\n'), moduleText(), 'run npm run generate:workshop-version');
});
