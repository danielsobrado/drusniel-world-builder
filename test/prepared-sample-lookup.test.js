import test from 'node:test';
import assert from 'node:assert/strict';
import { createSampleLookup, getPreparedSample, packSampleTable } from '../src/editor/world/PreparedSampleTable.js';

test('numeric sample lookup preserves exact coordinates and sparse dictionary values', () => {
  const values = new Map([
    ['-0.125:17.125', { weight: 0.123456789123456, patch: 'grove' }],
    ['-0.125:17.25', { weight: Infinity }],
    ['-0.125:-0.125', { weight: -Infinity, patch: null }],
    ['1000000.125:-0.25', { weight: 0, patch: false }],
    ['0:0', { weight: -0 }],
  ]);
  const lookup = createSampleLookup(packSampleTable(values));
  for (const [key, record] of values) {
    const [x, z] = key.split(':').map(Number);
    const found = lookup.getAt(x, z);
    assert.deepEqual(found, record);
    assert.equal(lookup.get(key), found);
    assert.equal(Object.isFrozen(found), true);
  }
  assert.equal(lookup.getAt(-0.125, 17.125000000000004), undefined);
  assert.equal(lookup.getAt(1000000.125, 0), undefined);
  assert.equal(lookup.getAt(-0, -0), lookup.get('0:0'));
  assert.equal(lookup.get('00:0'), undefined);
  assert.equal(lookup.get('-0:0'), undefined);
  assert.equal(lookup.get('0:0:0'), undefined);
});

test('legacy map and absent lookup retain the same return contract', () => {
  const map = new Map([['1:2', { height: 7 }]]);
  assert.equal(createSampleLookup(map), map);
  assert.equal(getPreparedSample(map, 1, 2), map.get('1:2'));
  assert.equal(getPreparedSample(map, 2, 1), null);
  assert.equal(getPreparedSample(undefined, 1, 2), null);
});

test('numeric lookup matches all 4096 deterministic mixed grid and fractional samples', () => {
  const values = new Map();
  for (let i = 0; i < 4096; i++) {
    const x = i < 2048 ? i % 64 : i + 0.125;
    const z = i < 2048 ? Math.floor(i / 64) : -i - 0.25;
    values.set(`${x}:${z}`, { weight: i, kind: i % 2 ? 'forest' : null });
  }
  const lookup = createSampleLookup(packSampleTable(values));
  for (const [key, record] of values) {
    const [x, z] = key.split(':').map(Number);
    assert.deepEqual(lookup.getAt(x, z), record);
    assert.equal(lookup.getAt(x, z), lookup.get(key));
  }
});
