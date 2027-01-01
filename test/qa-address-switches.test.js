import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { applyDerivedCacheSwitches } from '../src/cache/derivedCacheSwitches.js';
import { createDerivedCache } from '../src/cache/createDerivedCache.js';
import { resolveExplorationConfig } from '../src/editor/exploration/ExplorationConfig.js';
import { parseQaParams } from '../src/editor/performance/qa/parseQaParams.js';

const read = (file) => yaml.load(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));

test('the address turns the derived cache and its write queue off, and nothing else', () => {
  const { derivedCache } = read('editor.config.yaml');
  assert.deepEqual(applyDerivedCacheSwitches(derivedCache), derivedCache);
  assert.deepEqual(applyDerivedCacheSwitches(derivedCache, '?cacheWriteQueue=1'), derivedCache);
  const without = applyDerivedCacheSwitches(derivedCache, '?cacheWriteQueue=0');
  assert.deepEqual(without, { ...derivedCache, concurrency: { ...derivedCache.concurrency, maxQueuedWriteBytes: 0 } });
  const cache = createDerivedCache(without, { indexedDB: null, publishToPerfCounters: false });
  assert.equal(cache.writeQueue.maxBytes, 0);
  cache.dispose();
  for (const [asked, enabled] of [['0', false], ['false', false], ['1', true], ['true', true]]) {
    assert.equal(applyDerivedCacheSwitches({ ...derivedCache, enabled: !enabled }, `?ddc=${asked}`).enabled, enabled);
  }
  assert.equal(applyDerivedCacheSwitches(undefined, '?ddc=1'), undefined);
});

test('the address keeps no bodies of people between visits, and nothing else changes', () => {
  const source = read('config/exploration.yaml'), shipped = resolveExplorationConfig(structuredClone(source));
  assert.deepEqual(resolveExplorationConfig(structuredClone(source), '?peopleCache=1'), shipped);
  assert.deepEqual(resolveExplorationConfig(structuredClone(source), '?peopleCache=0'),
    { ...shipped, libraryPeople: { ...shipped.libraryPeople, cacheMiB: 0 } });
});

test('a route runs at the hour and in the weather of the address', () => {
  const evening = parseQaParams('?qa=settlement-approach&hour=20&weather=storm');
  assert.equal(evening.hour, 20);
  assert.equal(evening.captureWeather, 'storm');
  assert.equal(parseQaParams('?qa=chunk-cross').hour, null);
  assert.equal(parseQaParams('?qa=chunk-cross&hour=0').hour, 0);
  for (const hour of ['24', '-1', 'noon', '']) assert.throws(() => parseQaParams(`?qa=chunk-cross&hour=${hour}`), /hour/);
  assert.throws(() => parseQaParams('?qa=marlne-tavern&hour=20'), /Marlne/);
});
