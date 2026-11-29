import { PerfCounters } from '../../editor/performance/qa/PerfCounters.js';

/** Warm a bounded number of cold rock graphs in the actual cube-face pass. */
export function renderWithColdRockDrawBudget(renderer, target, rockRoot, limit, render) {
  const objects = renderer._objects;
  const nodes = renderer._nodes;
  const original = renderer._renderObjectDirect;
  if (!rockRoot || !renderer.backend?.isWebGPUBackend || typeof objects?.get !== 'function'
      || typeof nodes?.get !== 'function' || typeof nodes.nodeBuilderCache?.has !== 'function' || typeof original !== 'function') {
    render();
    return true;
  }

  const ownDraw = Object.hasOwn(renderer, '_renderObjectDirect');
  let cold = 0;
  let deferred = 0;
  renderer._renderObjectDirect = function (object, material, scene, camera, lights, group, clipping, passId) {
    if (object.isInstancedMesh && object.parent === rockRoot && renderer.getRenderTarget() === target) {
      // Use the pinned Three renderer's render object and node cache for this exact pass.
      const draw = objects.get(object, material, scene, camera, lights, renderer._currentRenderContext, clipping, passId);
      const ready = nodes.get(draw).nodeBuilderState || nodes.nodeBuilderCache.has(draw.initialCacheKey);
      if (!ready && cold++ >= limit) {
        deferred++;
        return;
      }
    }
    return original.apply(this, arguments);
  };
  try {
    render();
  } finally {
    if (ownDraw) renderer._renderObjectDirect = original;
    else delete renderer._renderObjectDirect;
  }
  if (deferred > 0) {
    PerfCounters.inc('waterReflectionColdRockDrawsDeferred', deferred);
    PerfCounters.inc('waterReflectionCubeFacesHeld');
  }
  return deferred === 0;
}
