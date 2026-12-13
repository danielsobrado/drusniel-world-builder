import { createDiscBillboardGeometry } from './DiscBillboardGeometry.js';

/** Analytic particles derive their position from instanceIndex, not a transform buffer. */
export function createAnalyticParticleMesh(three, material, capacity, matrixFree = false, discBillboard = false) {
  if (!Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError('Invalid particle capacity');
  const quad = discBillboard ? createDiscBillboardGeometry(three) : new three.PlaneGeometry(1, 1);
  if (!matrixFree) {
    try {
      return new three.InstancedMesh(quad, material, capacity);
    } catch (error) {
      quad.dispose();
      throw error;
    }
  }
  const geometry = new three.InstancedBufferGeometry();
  try {
    geometry.copy(quad);
    geometry.instanceCount = capacity;
    return new three.Mesh(geometry, material);
  } catch (error) {
    geometry.dispose();
    throw error;
  } finally {
    quad.dispose();
  }
}

export function particleDrawCount(mesh) {
  return mesh.geometry.isInstancedBufferGeometry ? mesh.geometry.instanceCount : mesh.count;
}

export function setParticleDrawCount(mesh, count, capacity) {
  const next = Number.isFinite(count) ? Math.min(capacity, Math.max(0, Math.floor(count))) : 0;
  if (mesh.geometry.isInstancedBufferGeometry) mesh.geometry.instanceCount = next;
  else mesh.count = next;
  return next;
}
