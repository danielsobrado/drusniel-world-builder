const COMPLEX_BYTES = 8;
const LOCAL_BUFFERS = 2;

export function oceanFftWorkgroupPlan(topology, limits) {
  const { size, cascades } = topology;
  const sharedBytes = size * COMPLEX_BYTES * LOCAL_BUFFERS;
  const groups = size * cascades;
  if (!limits || !Number.isInteger(size) || size < 4 || (size & (size - 1)) !== 0
      || !(size <= limits.maxComputeInvocationsPerWorkgroup)
      || !(size <= limits.maxComputeWorkgroupSizeX)
      || !(sharedBytes <= limits.maxComputeWorkgroupStorageSize)
      || !(groups <= limits.maxComputeWorkgroupsPerDimension)) return null;
  return { size, sharedBytes, dispatch: [groups, 1, 1] };
}
