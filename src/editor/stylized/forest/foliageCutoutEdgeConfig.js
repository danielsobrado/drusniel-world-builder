export const MAX_FOLIAGE_CUTOUT_EDGE_AIR = 0.75;

export function validateFoliageCutoutEdgeAir(value) {
  if (!Number.isFinite(value) || value < 0 || value > MAX_FOLIAGE_CUTOUT_EDGE_AIR) {
    throw new Error(`Foliage cutout edge air must be between 0 and ${MAX_FOLIAGE_CUTOUT_EDGE_AIR}.`);
  }
  return value;
}
