import { PerfCounters } from './PerfCounters.js';

export function particleTelemetryRequested() {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('particleTelemetry') === '1';
}

/** Cumulative update-side observations; not actual draws or GPU timings. */
export function recordParticleWork(family, metrics) {
  for (const [key, value] of Object.entries(metrics)) {
    if (Number.isFinite(value) && value >= 0) PerfCounters.inc(`particleWork.${family}.${key}`, value);
  }
}

export function particleUploadBytes(instances, streams) {
  if (!Number.isSafeInteger(instances) || instances < 0 || !Number.isSafeInteger(streams) || streams < 0) return 0;
  return instances * streams * 4 * Float32Array.BYTES_PER_ELEMENT;
}

export function offeredParticleInstances(mesh, active = true) {
  if (!active || !mesh?.visible) return 0;
  const count = mesh.geometry?.isInstancedBufferGeometry ? mesh.geometry.instanceCount : mesh.count;
  return Number.isSafeInteger(count) && count >= 0 ? count : 0;
}
