import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeTerrainBatchCandidates } from '../src/editor/performance/qa/TerrainBatchCensus.js';
import { summarizeVegetationCensus } from '../scripts/lib/perf-vegetation-census.mjs';

test('terrain batching census separates targets, material identities and shared geometry', () => {
  const index = {}, position = {}, uv = {};
  const material = { name: 'terrain-near', userData: { regionalTerrainFeatures: 3 } };
  const sameName = { ...material };
  const target = { texture: { name: 'beauty' } };
  const mesh = (attrs = { position, uv }) => ({ geometry: { index, attributes: attrs, drawRange: { start: 0, count: 6 } } });
  const a = mesh(), b = mesh(), c = mesh(), d = mesh(), e = mesh({ position, uv: {} });
  const draws = [
    { object: a, material, target }, { object: b, material, target },
    { object: a, material, target }, // repeated submission not a further saving
    { object: c, material: sameName, target },
    { object: d, material, target: null },
    { object: e, material, target },
    { object: { geometry: {} }, material, target },
  ];
  const result = summarizeTerrainBatchCandidates(draws);
  assert.equal(result.totalDraws, 7);
  assert.equal(result.minimumDraws, 6);
  assert.equal(result.maximumPossibleDrawReduction, 1);
  assert.equal(result.ungroupableDraws, 1);
  assert.equal(result.groups.length, 4);
  assert.deepEqual(result.groups[0], { target: 'beauty', material: 'terrain-near',
    regionalFeatures: 3, uniqueSlots: 2, draws: 3 });
});

test('terrain batching census remains optional in older vegetation QA captures', () => {
  const raw = { frames: 1, viewport: { width: 10, height: 10 }, camera: {}, passes: { main: {}, shadow: {}, other: {} }, area: {} };
  assert.equal(summarizeVegetationCensus(raw).terrainBatching, undefined);
  const terrainBatching = summarizeTerrainBatchCandidates([]);
  assert.deepEqual(summarizeVegetationCensus({ ...raw, terrainBatching }).terrainBatching, terrainBatching);
});
