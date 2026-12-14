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

test('already ordered particles preserve stable ties without calling the sort', () => {
  PerfCounters.reset();
  const writer = createParticleBufferWriter(4, true), source = simulator();
  source.state.pz = [-4, -4, -2, -1];
  source.state.rot = [10, 20, 30, 40];
  const evaluate = source.evaluate;
  source.evaluate = (i, out) => {
    const type = evaluate(i, out);
    out.alpha = 1;
    return type;
  };
  assert.equal(writer.write(source, camera, forward), 4);
  assert.deepEqual([0, 1, 2, 3].map(i => writer.streams.vfxB[i * 4]), [10, 20, 30, 40]);
  assert.equal(PerfCounters.get('particleWork.vfx.depthSortCalls'), 0);
  assert.equal(PerfCounters.get('particleWork.vfx.depthSortSkipped'), 1);
  source.state.pz = [-2, -4, -4, -1];
  writer.write(source, camera, forward);
  assert.deepEqual([0, 1, 2, 3].map(i => writer.streams.vfxB[i * 4]), [20, 30, 10, 40]);
  assert.equal(PerfCounters.get('particleWork.vfx.depthSortCalls'), 1);
  PerfCounters.reset();
});

test('depth ordering uses the same float32 keys as the stable reference sort', () => {
  const count = 4096;
  const source = simulator();
  source.count = count;
  source.state.px = new Float32Array(count);
  source.state.py = new Float32Array(count);
  source.state.pz = Float64Array.from({ length: count }, (_, i) => -((i * 997) % 103) - i * 1e-10);
  source.state.rot = Float32Array.from({ length: count }, (_, i) => i);
  source.state.emissive = new Float32Array(count);
  const evaluate = source.evaluate;
  source.evaluate = (i, out) => {
    const type = evaluate(i, out);
    out.alpha = 1;
    return type;
  };
  const writer = createParticleBufferWriter(count);
  assert.equal(writer.write(source, camera, forward), count);
  const expected = Uint32Array.from({ length: count }, (_, i) => i);
  expected.sort((a, b) => Math.fround(-source.state.pz[b]) - Math.fround(-source.state.pz[a]));
  assert.deepEqual(Array.from({ length: count }, (_, i) => writer.streams.vfxB[i * 4]), [...expected]);
});

test('atlas workload distinguishes integer and blended tiles after packing and rejection', () => {
  PerfCounters.reset();
  const writer = createParticleBufferWriter(4, true);
  const source = simulator();
  const evaluate = source.evaluate;
  source.evaluate = (i, out) => {
    const type = evaluate(i, out);
    out.tile = [3, 5, 6.25, 7.9999][i];
    return type;
  };
  assert.equal(writer.write(source, camera, forward), 3);
  assert.equal(PerfCounters.get('particleWork.vfx.atlasIntegerTileInstances'), 1);
  assert.equal(PerfCounters.get('particleWork.vfx.atlasFractionalTileInstances'), 2);
  PerfCounters.reset();
});

test('lighting counters follow packed flags and preserve emissive unlit particles', () => {
  PerfCounters.reset();
  const writer = createParticleBufferWriter(4, true);
  assert.equal(writer.write(simulator(), camera, forward), 3);
  assert.equal(PerfCounters.get('particleWork.vfx.unlitInstances'), 2);
  assert.equal(PerfCounters.get('particleWork.vfx.litInstances'), 1);
  assert.equal(writer.streams.vfxD[7], 1);
  assert.equal(writer.streams.vfxE[6], 1);
  PerfCounters.reset();
});
