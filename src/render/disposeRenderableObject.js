import { PerfCounters } from '../editor/performance/qa/PerfCounters.js';

/** Sums unique typed-array byte lengths across a geometry's attributes and index. */
export function geometryByteLength(geometry) {
  if (!geometry) return 0;
  const seen = new Set();
  let bytes = 0;
  const add = (attribute) => {
    const buffer = attribute?.array?.buffer;
    if (!buffer || seen.has(buffer)) return;
    seen.add(buffer);
    bytes += buffer.byteLength ?? 0;
  };
  if (geometry.index) add(geometry.index);
  for (const attribute of Object.values(geometry.attributes ?? {})) add(attribute);
  return bytes;
}

/**
 * Releases a Three.js renderable (`Mesh`, `InstancedMesh`, `Line`, `Points`) whose
 * material may outlive it.
 *
 * Three.js r187 `WebGPURenderer` retains every rendered `RenderObject` in a strong
 * `Set` (`RenderObjects._renderObjects`) and only removes it on the object's,
 * material's, or lights-node's `'dispose'` event — `geometry.dispose()` clears GPU
 * vertex state without removing the `RenderObject` or clearing its `vertexBuffers`
 * / `geometry` references. Plain `THREE.Mesh` has no `.dispose()` method, so
 * removing one without dispatching `'dispose'` permanently retains its CPU
 * `ArrayBuffer` backing stores for the lifetime of the shared material.
 */
export function disposeRenderableObject(object, { drawPreparation = null } = {}) {
  if (!object) return 0;
  drawPreparation?.cancel?.(object);
  object.removeFromParent?.();
  const bytes = geometryByteLength(object.geometry);
  object.geometry?.dispose?.();
  if (typeof object.dispose === 'function') {
    object.dispose();
  } else if (typeof object.dispatchEvent === 'function') {
    object.dispatchEvent({ type: 'dispose' });
  }
  PerfCounters.inc('renderableObjectsDisposed');
  if (bytes > 0) PerfCounters.inc('renderableDisposedGeometryBytes', bytes);
  return bytes;
}
