export const IMPOSTOR_WORKGROUP_SIZE = 64;
const UINT_BYTES = 4;

export function impostorCompactionPlan(capacity, limits, width = IMPOSTOR_WORKGROUP_SIZE) {
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 0xffffffff
      || !Number.isInteger(width) || width < 2 || width > 256 || (width & (width - 1)) !== 0) return null;
  const sharedBytes = (2 * width + 1) * UINT_BYTES;
  const groups = Math.ceil(capacity / width);
  if (!limits || !(width <= limits.maxComputeInvocationsPerWorkgroup)
      || !(width <= limits.maxComputeWorkgroupSizeX) || !(sharedBytes <= limits.maxComputeWorkgroupStorageSize)
      || !(groups <= limits.maxComputeWorkgroupsPerDimension)) return null;
  return Object.freeze({ width, sharedBytes, maxGroups: groups });
}

export function impostorCullDispatch(count, plan) {
  return plan ? [Math.max(1, Math.ceil(count / plan.width)), 1, 1] : Math.max(1, count);
}
