import * as THREE from 'three/webgpu';
import { GpuTreeImpostorBatch } from '../../src/editor/stylized/impostor/GpuTreeImpostorBatch.js';
import { compileComputePipelines } from '../../src/render/preparation/AsyncComputePipelines.js';

const CAPACITY = 65536;
const ORIGIN = Object.freeze({ x: 0, z: 0 });
const COUNTS = [1, 63, 64, 65, 129, CAPACITY, 0];
const VISIBILITY = [0, 1, 50, 100];

function makeRecords(count, percent) {
  const expected = [];
  const records = Array.from({ length: count }, (_, id) => {
    const visible = ((Math.imul(id + 1, 2654435761) >>> 0) % 100) < percent;
    if (visible) expected.push(id);
    return { x: 0, y: 0, z: visible ? -20 : 20, scale: 1, yaw: 0, fade: 1, seed: 0.5, radius: 0.1 };
  });
  return { records, expected };
}

function createBatch(renderer, candidate) {
  const material = new THREE.MeshBasicMaterial();
  const scene = new THREE.Scene();
  const atlas = { width: 4, height: 8, columns: 8, rows: 2, tileSize: 128,
    lowElevationDegrees: 12, highElevationDegrees: 58 };
  const batch = new GpuTreeImpostorBatch({ renderer, scene, atlas, capacity: CAPACITY,
    name: candidate ? 'qa workgroup' : 'qa control', workgroupCompaction: candidate,
    getSharedMaterial: () => ({ material, uniforms: { windStrength: { value: 0 } } }) });
  return { batch, dispose() { batch.dispose(); material.dispose(); } };
}

async function readIds(renderer, batch) {
  const draw = new Uint32Array(await renderer.getArrayBufferAsync(batch.drawBuffer));
  const count = draw[1];
  if (count > batch.capacity) return { count, ids: [], valid: false };
  const ids = count ? Array.from(new Uint32Array(await renderer.getArrayBufferAsync(batch.visibleBuffer, null, 0, count * 4))).sort((a, b) => a - b) : [];
  return { count, ids, valid: draw[0] === 6 && draw[2] === 0 && draw[3] === 0 && draw[4] === 0 };
}

async function correctness(renderer, camera, candidate) {
  const fixture = createBatch(renderer, candidate), { batch } = fixture;
  try {
    if (candidate && !batch.compactionPlan) throw new Error('Workgroup candidate did not activate.');
    const started = performance.now();
    await compileComputePipelines(renderer, batch.cullPass);
    const compileMs = performance.now() - started;
    const cases = [];
    for (const count of COUNTS) for (const percent of count === 0 ? [0] : VISIBILITY) {
      const { records, expected } = makeRecords(count, percent);
      batch.setRecords(records);
      batch.update(camera, ORIGIN);
      const actual = await readIds(renderer, batch);
      cases.push({ count, percent, expected: expected.length, actual: actual.count,
        pass: actual.valid && actual.count === expected.length && actual.ids.every((id, i) => id === expected[i]) });
    }
    return { candidate, active: Boolean(batch.compactionPlan), compileMs, cases, pass: cases.every(row => row.pass) };
  } finally { fixture.dispose(); }
}

function median(values) {
  return values.length ? [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] : null;
}

async function benchmark(renderer, device, camera, candidate) {
  const fixture = createBatch(renderer, candidate), { batch } = fixture;
  const rows = [];
  try {
    if (candidate && !batch.compactionPlan) throw new Error('Workgroup candidate did not activate.');
    await compileComputePipelines(renderer, batch.cullPass);
    for (const percent of VISIBILITY) {
      const { records, expected } = makeRecords(CAPACITY, percent);
      batch.setRecords(records); batch.update(camera, ORIGIN);
      await device.queue.onSubmittedWorkDone();
      const dispatch = () => renderer.compute(batch.cullPass);
      for (let i = 0; i < 10; i++) dispatch();
      await device.queue.onSubmittedWorkDone();
      const count = 60, cpu = [], gpu = [];
      const timestamps = device.features.has('timestamp-query');
      if (timestamps) await renderer.resolveTimestampsAsync('compute');
      for (let i = 0; i < count; i++) {
        const started = performance.now(); dispatch(); cpu.push(performance.now() - started);
        if (timestamps) {
          const duration = await renderer.resolveTimestampsAsync('compute');
          if (Number.isFinite(duration) && duration > 0) gpu.push(duration);
        } else await device.queue.onSubmittedWorkDone();
      }
      await device.queue.onSubmittedWorkDone();
      const started = performance.now();
      for (let i = 0; i < count; i++) dispatch();
      await device.queue.onSubmittedWorkDone();
      rows.push({ candidate, percent, visible: expected.length, count,
        cpuMedianMs: median(cpu), gpuMedianMs: median(gpu), gpuSamples: gpu.length,
        queueDrainMsPerCull: (performance.now() - started) / count });
    }
    return rows;
  } finally { fixture.dispose(); }
}

async function run({ timing = false } = {}) {
  const renderer = new THREE.WebGPURenderer({ antialias: false, trackTimestamp: true, powerPreference: 'high-performance' });
  await renderer.init();
  const device = renderer.backend.device;
  const errors = [];
  try {
    if (!renderer.backend.isWebGPUBackend || !device) throw new Error('Native WebGPU required.');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    const info = device.adapterInfo ?? adapter?.info;
    const fallback = info?.isFallbackAdapter ?? adapter?.isFallbackAdapter;
    const description = [info?.vendor, info?.architecture, info?.description].filter(Boolean).join(' ');
    if (fallback !== false || !description || /swiftshader|llvmpipe|software|warp/i.test(description)) {
      throw new Error('Native non-fallback adapter not established: ' + description);
    }
    device.addEventListener('uncapturederror', event => errors.push(event.error.message));
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    const cases = [];
    for (const candidate of [false, true]) cases.push(await correctness(renderer, camera, candidate));
    const timings = [];
    if (timing && cases.every(row => row.pass)) {
      for (const candidate of [false, true, true, false]) timings.push(...await benchmark(renderer, device, camera, candidate));
    }
    await device.queue.onSubmittedWorkDone();
    return { adapter: { description, fallback, three: THREE.REVISION, features: [...device.features] },
      cases, timings, errors, pass: cases.every(row => row.pass) && errors.length === 0 };
  } finally { renderer.dispose(); }
}

window.__impostorCompactionQa = { run };
