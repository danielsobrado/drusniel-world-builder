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
const settings = { databaseName: 'test', maxBytes: 192 * MIB, highWatermark: 0.9, lowWatermark: 0.75, maxRecordBytes: 32 * MIB, compression: 'auto' };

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

test('meshes have a database of their own, where the oldest make room and terrain pages do not count', async () => {
  const indexedDB = createFakeIndexedDb(), { databaseName, ...limits } = settings, { now } = Date;
  const pages = new IndexedDbDerivedCacheStore({ indexedDB, storage: null });
  await pages.put('page', new Uint8Array(100), { domain: CACHE_DOMAINS.TERRAIN_PAGE });
  const stored = (name) => [...indexedDB.getRawStore(name, 'blobs').values()];
  await laneOver(indexedDB, { ...limits, databaseName: undefined })({ style: STYLE, kind: 'barrels', variant: 0 });
  const [{ bytes: { byteLength } }] = stored('drusniel-lab-meshes');
  assert.deepEqual(stored(pages.databaseName).map(({ key }) => key), ['page']);
  let time = 1;
  Date.now = () => (time += 1);
  try {
    const small = laneOver(indexedDB, { databaseName: 'small', maxBytes: Math.ceil(byteLength * 2.5), highWatermark: 1 });
    for (const seed of [1, 2, 3, 4]) await small({ style: { ...STYLE, finishes: ['limewash', 'ochre'].slice(seed % 2), key: `town-${seed}` }, kind: 'barrels', variant: seed });
    assert.equal(indexedDB.getBlobPutCount(), 6, 'one page, and five meshes');
    assert.ok(stored('small').length > 0 && stored('small').reduce((sum, { bytes }) => sum + bytes.byteLength, 0) <= byteLength * 2.5);
  } finally { Date.now = now; }
});

test('the version of the generator is that of its source', () => {
  assert.equal(readFileSync(OUTPUT, 'utf8').replaceAll('\r\n', '\n'), moduleText(), 'run npm run generate:workshop-version');
});
