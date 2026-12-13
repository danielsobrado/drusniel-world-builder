import assert from 'node:assert/strict';
import test from 'node:test';
import { SnowParticlePopulation } from '../src/editor/stylized/snow/SnowParticlePopulation.js';

test('growth is bounded and not published before the simulation step', () => {
  const p = new SnowParticlePopulation(16384);
  assert.equal(p.next(0.0625), 1024);
  assert.equal(p.live, 0);
  p.publish(1024);
  assert.equal(p.next(0.0625), 2048);
  assert.equal(p.live, 1024);
});

test('shrink retires the suffix immediately even if demand recovers before compute', () => {
  const p = new SnowParticlePopulation(16384);
  p.publish(16384);
  p.request(4096);
  assert.equal(p.live, 4096);
  p.request(16384);
  assert.equal(p.live, 4096);
  assert.equal(p.next(0.0625), 5120);
});

test('zero budget, reset and recovery cannot expose retired indices', () => {
  const p = new SnowParticlePopulation(100);
  p.publish(100);
  p.request(0);
  assert.equal(p.next(0.08), 0);
  p.request(100);
  assert.equal(p.next(0.08), 8);
  p.publish(8);
  p.reset();
  assert.equal(p.live, 0);
  assert.equal(p.next(0.08), 8);
});

test('counts are bounded for invalid requests, time and small capacity', () => {
  const p = new SnowParticlePopulation(17);
  for (const dt of [0, -1, NaN, Infinity]) assert.equal(p.next(dt), 0);
  p.request(999);
  assert.equal(p.next(10), 17);
  p.request(3.9);
  assert.equal(p.next(1), 3);
  p.request(NaN);
  assert.equal(p.target, 17);
  assert.throws(() => new SnowParticlePopulation(0), RangeError);
});
