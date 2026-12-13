import assert from 'node:assert/strict';
import test from 'node:test';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';
import { offeredParticleInstances, particleTelemetryRequested, particleUploadBytes, recordParticleWork } from '../src/editor/performance/qa/ParticleWorkTelemetry.js';

test('logical upload bytes count only marked live vec4 prefixes', () => {
  assert.equal(particleUploadBytes(12288, 5), 983040);
  assert.equal(particleUploadBytes(100, 5), 8000);
  assert.equal(particleUploadBytes(0, 5), 0);
  assert.equal(particleUploadBytes(Infinity, 5), 0);
});

test('offered counts respect visibility, parent activation and both mesh types', () => {
  const matrix = { visible: true, count: 25, geometry: {} };
  const analytic = { visible: true, geometry: { isInstancedBufferGeometry: true, instanceCount: 17 } };
  assert.equal(offeredParticleInstances(matrix), 25);
  assert.equal(offeredParticleInstances(analytic), 17);
  assert.equal(offeredParticleInstances(analytic, false), 0);
  matrix.visible = false;
  assert.equal(offeredParticleInstances(matrix), 0);
  analytic.geometry.instanceCount = Infinity;
  assert.equal(offeredParticleInstances(analytic), 0);
});

test('cumulative metrics preserve independent families and existing frame deltas', () => {
  PerfCounters.reset();
  const previous = PerfCounters.snapshot();
  recordParticleWork('ambient', { updates: 1, offeredInstances: 10 });
  recordParticleWork('vfx', { updates: 1, offeredInstances: 3, logicalUploadBytes: 240, simulationCpuMs: 0.5 });
  recordParticleWork('vfx', { updates: 1, offeredInstances: 2, logicalUploadBytes: 160, simulationCpuMs: NaN });
  assert.deepEqual(PerfCounters.advance(previous), {
    'particleWork.ambient.updates': 1, 'particleWork.ambient.offeredInstances': 10,
    'particleWork.vfx.updates': 2, 'particleWork.vfx.offeredInstances': 5,
    'particleWork.vfx.logicalUploadBytes': 400, 'particleWork.vfx.simulationCpuMs': 0.5,
  });
  assert.deepEqual(PerfCounters.advance(previous), {});
  PerfCounters.reset();
});

test('telemetry defaults off without a browser', () => {
  assert.equal(particleTelemetryRequested(), false);
});
