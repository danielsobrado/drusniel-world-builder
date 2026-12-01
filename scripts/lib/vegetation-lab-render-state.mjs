import { isDeepStrictEqual } from 'node:util';

export function assertLabShadows(state, expectedCount = null) {
  if (!Array.isArray(state?.shadows) || (expectedCount !== null && state.shadows.length !== expectedCount) ||
      state.shadows.some(shadow => shadow.dirty || !shadow.allocated ||
        !Number.isFinite(shadow.width) || shadow.width <= 0 ||
        !Number.isFinite(shadow.height) || shadow.height <= 0)) {
    throw new Error('Tracked shadow maps have not converged.');
  }
}

export function assertLabRenderState(reference, current, resetCount) {
  assertLabShadows(current, reference.shadows.length);
  if (!current.path || current.path !== reference.path || current.topology !== reference.topology ||
      !isDeepStrictEqual(reference.shadows, current.shadows)) {
    throw new Error('Render path, topology or shadow allocation changed.');
  }
  if (current.path !== 'post-processing') {
    if (resetCount !== null || current.temporal !== null) throw new Error('Unexpected temporal state.');
    return;
  }
  const temporal = current.temporal;
  if (!temporal || !Number.isInteger(resetCount) || temporal.resetCount !== resetCount ||
      temporal.reactive || (temporal.taaEnabled && !temporal.taaValid) ||
      (temporal.ssrEnabled && !temporal.ssrValid) ||
      temporal.taaEnabled !== reference.temporal?.taaEnabled ||
      temporal.ssrEnabled !== reference.temporal?.ssrEnabled ||
      temporal.atmosphereQuality !== reference.temporal?.atmosphereQuality) {
    throw new Error('Temporal history reset, convergence or render quality mismatch.');
  }
}
