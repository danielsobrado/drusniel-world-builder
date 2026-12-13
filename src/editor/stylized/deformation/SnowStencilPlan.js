const TILE_WIDTH = 8;
const VEC4_BYTES = 16;
export const SNOW_UPWIND_SCALE = 1.6;
export const SNOW_STENCIL_HALO = Math.max(1, Math.ceil(SNOW_UPWIND_SCALE));

export function snowStencilPlan(size, limits) {
  const width = TILE_WIDTH;
  const halo = SNOW_STENCIL_HALO;
  const stride = width + 2 * halo;
  const lanes = width * width;
  const entries = stride * stride;
  const sharedBytes = entries * VEC4_BYTES;
  if (!Number.isSafeInteger(size) || size < width || size % width !== 0) return null;
  const tilesPerAxis = size / width;
  const groups = tilesPerAxis * tilesPerAxis;
  if (!limits || !(lanes <= limits.maxComputeInvocationsPerWorkgroup)
      || !(lanes <= limits.maxComputeWorkgroupSizeX)
      || !(sharedBytes <= limits.maxComputeWorkgroupStorageSize)
      || !(groups <= limits.maxComputeWorkgroupsPerDimension)) return null;
  return Object.freeze({ size, width, halo, stride, lanes, entries, sharedBytes, tilesPerAxis, groups });
}

export function snowStencilEligible(plan, relaxDt, windX, windZ) {
  return Boolean(plan && Number.isFinite(relaxDt) && relaxDt > 0.001
    && Number.isFinite(windX) && Number.isFinite(windZ)
    && Math.abs(windX) * SNOW_UPWIND_SCALE <= plan.halo
    && Math.abs(windZ) * SNOW_UPWIND_SCALE <= plan.halo);
}
