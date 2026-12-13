import assert from 'node:assert/strict';
import test from 'node:test';
import { GpuSnowComputeField } from '../src/editor/stylized/snow/GpuSnowComputeField.js';
import { SnowParticlePopulation } from '../src/editor/stylized/snow/SnowParticlePopulation.js';

const field = (budgetedDraw = true) => Object.assign(Object.create(GpuSnowComputeField.prototype), {
  supported: true, initialized: true, current: 1, count: 16384, budgetedDraw,
  ground: { ready: true }, mesh: { count: 16384, visible: true },
});

test('budget registers full demand and restores the draw prefix without changing capacity', () => {
  const snow = field();
  const calls = [];
  snow.applyParticleBudget({ request: (...args) => { calls.push(args); return 0.25; } });
  assert.deepEqual(calls, [['ambient', 16384]]);
  assert.equal(snow.mesh.count, 4096);
  assert.equal(snow.count, 16384);
  snow.applyParticleBudget({ request: () => 0 });
  assert.equal(snow.mesh.visible, false);
  snow.applyParticleBudget({ request: () => 1 });
  assert.equal(snow.mesh.visible, true);
  assert.equal(snow.mesh.count, 16384);
});

test('cold, inactive and unavailable ground do not request candidate budget', () => {
  for (const change of [{ initialized: false }, { current: 0 }, { ground: { ready: false } }]) {
    const snow = Object.assign(field(), change);
    snow.applyParticleBudget({ request: () => { throw new Error('unexpected demand'); } });
    assert.equal(snow.mesh.visible, false);
    assert.equal(snow.mesh.count, 0);
  }
});

test('control does not change its draw count or request additional budget', () => {
  const snow = field(false);
  snow.applyParticleBudget({ request: () => { throw new Error('unexpected demand'); } });
  assert.equal(snow.mesh.count, 16384);
  assert.equal(snow.mesh.visible, true);
});

test('pending preparation cannot publish a draw even with an initialized particle field', () => {
  const snow = Object.assign(field(false), { preparation: { ready: () => false } });
  snow.applyParticleBudget(null);
  assert.equal(snow.mesh.visible, false);
});

test('adaptive draw never exposes retired particles and still requests demand at zero', () => {
  const snow = field();
  snow.population = new SnowParticlePopulation(snow.count);
  snow.population.publish(snow.count);
  snow.applyParticleBudget({ request: () => 0.25 });
  assert.equal(snow.mesh.count, 4096);
  snow.applyParticleBudget({ request: () => 1 });
  assert.equal(snow.mesh.count, 4096);
  assert.equal(snow.population.target, 16384);
  snow.applyParticleBudget({ request: () => 0 });
  assert.equal(snow.mesh.count, 0);
  snow.initialized = false;
  const calls = [];
  snow.applyParticleBudget({ request: (...args) => { calls.push(args); return 1; } });
  assert.deepEqual(calls, [['ambient', 16384]]);
  assert.equal(snow.mesh.count, 0);
  assert.equal(snow.mesh.visible, false);
  assert.equal(snow.population.target, 16384);
});
