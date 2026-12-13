import { SNOW_BRUSH_BIN_TEXELS } from './SnowBrushBins.js';

const LANES = 64;
const PADDED_UINT_BYTES = 16;

export function snowSparsePlan(size, limits) {
  const width = SNOW_BRUSH_BIN_TEXELS;
  const axis = size / width;
  if (!Number.isSafeInteger(size) || !Number.isInteger(axis) || axis < 1) return null;
  const bins = axis * axis;
  const groupsPerBin = width * width / LANES;
  if (!limits || !(LANES <= limits.maxComputeInvocationsPerWorkgroup)
      || !(LANES <= limits.maxComputeWorkgroupSizeX)
      || !(bins * PADDED_UINT_BYTES <= limits.maxUniformBufferBindingSize)
      || !(bins * groupsPerBin <= limits.maxComputeWorkgroupsPerDimension)) return null;
  return Object.freeze({ width, axis, bins, lanes: LANES, groupsPerBin });
}

/** A zero count selects the full-field control, never a partial no-op. */
export function collectSnowDirtyBins(plan, packed, output, { synchronized, moved, relaxDt }) {
  if (!plan || !synchronized || moved || relaxDt !== 0
      || packed?.length !== plan.bins * 4 || output.length !== plan.bins) return 0;
  let count = 0;
  for (let bin = 0; bin < plan.bins; bin++) {
    if (packed[bin * 4 + 2] > 0) output[count++] = bin;
  }
  return count < plan.bins ? count : 0;
}
