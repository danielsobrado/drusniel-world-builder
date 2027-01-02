import { hash2d, valueNoise } from '../world/valueNoise2d.js';

const WARP_SEED = 0x62757368;
const WARP_SHARE = 0.35;

// Share a quantile of the habitat-weighted palette inside an irregular patch.
export function patchRoll(roll, x, z, seed, { patchMeters, dominantShare }) {
  if (dominantShare <= 0) return roll;
  if (roll >= dominantShare && dominantShare < 1) return (roll - dominantShare) / (1 - dominantShare);
  const u = x / patchMeters, v = z / patchMeters;
  const warp = WARP_SHARE * valueNoise(u, v, seed ^ WARP_SEED);
  return hash2d(Math.floor(u + warp), Math.floor(v - warp), seed);
}
