import assert from 'node:assert/strict';
import test from 'node:test';
import { PerfCounters } from '../src/editor/performance/qa/PerfCounters.js';
import { createParticleBufferWriter, PARTICLE_STREAMS } from '../src/editor/vfx/particles/ParticleBufferWriter.js';

const camera = { x: 0, y: 0, z: 0 };
const forward = { x: 0, y: 0, z: -1 };
function simulator() {
  return {
    count: 4,
    state: { px: [0, 0, 0, 0], py: [0, 0, 0, 0], pz: [-2, -4, -1, -3], rot: [0, 0, 0, 0], emissive: [1, 1, 1, 1] },
    evaluate(i, look) {
      Object.assign(look, { alpha: i === 1 ? 0 : 1, size: 1, tile: 0, heat: 0.5, ax: 0, ay: 1, az: 0, axLen: 1,
        r: 1, g: 1, b: 1, orient: 0, seed: 0.1, additive: i === 0 ? 1 : 0, lifeT: 0.5 });
      return { ramp: 0, lit: i % 2, billow: i === 1 || i === 3 };
    },
  };
}

test('noise workload counters count only packed particles after rejection', () => {
  PerfCounters.reset();
  const writer = createParticleBufferWriter(4, true);
  assert.equal(writer.write(simulator(), camera, forward), 3);
  assert.equal(PerfCounters.get('particleWork.vfx.billowInstances'), 1);
  assert.equal(PerfCounters.get('particleWork.vfx.nonBillowInstances'), 2);
  assert.equal(PerfCounters.get('particleWork.vfx.rejectedInstances'), 1);
  assert.deepEqual([writer.streams.vfxA[2], writer.streams.vfxA[6], writer.streams.vfxA[10]], [-3, -2, -1]);
  PerfCounters.reset();
});

test('telemetry does not change particle streams or additive packing', () => {
  PerfCounters.reset();
  const control = createParticleBufferWriter(4), diagnostic = createParticleBufferWriter(4, true);
  control.write(simulator(), camera, forward);
  assert.deepEqual(PerfCounters.snapshot(), {});
  diagnostic.write(simulator(), camera, forward);
  for (const name of PARTICLE_STREAMS) assert.deepEqual(diagnostic.streams[name], control.streams[name]);
  assert.equal(control.streams.vfxE[6], 1);
  PerfCounters.reset();
});

test('empty updates do not replay previous billow counts', () => {
  PerfCounters.reset();
  const writer = createParticleBufferWriter(4, true);
  writer.write(simulator(), camera, forward);
  const previous = PerfCounters.snapshot();
  assert.equal(writer.write({ count: 0, state: {} }, camera, forward), 0);
  assert.equal(PerfCounters.get('particleWork.vfx.billowInstances'), previous['particleWork.vfx.billowInstances']);
  assert.equal(PerfCounters.get('particleWork.vfx.nonBillowInstances'), previous['particleWork.vfx.nonBillowInstances']);
  PerfCounters.reset();
});
