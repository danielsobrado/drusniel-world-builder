// P4 interior single-bounce oracle (05-light-transport, "Interiors"): 256 cosine-weighted
// rays from a receiver, first solid hit, hitAlbedo × hitDirectIrradiance / π per channel,
// misses count as zero, the mean times receiver albedo once. A QA reference for the
// existing patch solver, never a production pass.

const RAYS = 256;
const GOLDEN = 0.6180339887498949;
const LIFT_M = 0.002;
const RANGE_M = 64;
const fract = x => x - Math.floor(x);

function tangentFrame(n) {
  const helper = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const t = [helper[1] * n[2] - helper[2] * n[1], helper[2] * n[0] - helper[0] * n[2], helper[0] * n[1] - helper[1] * n[0]];
  const length = Math.hypot(...t);
  const tangent = t.map(c => c / length);
  const bitangent = [n[1] * tangent[2] - n[2] * tangent[1], n[2] * tangent[0] - n[0] * tangent[2], n[0] * tangent[1] - n[1] * tangent[0]];
  return { tangent, bitangent };
}

/** The 256 local cosine-weighted directions (z is the normal axis). */
export const BOUNCE_DIRECTIONS = Object.freeze(Array.from({ length: RAYS }, (_, i) => {
  const u = (i + 0.5) / RAYS;
  const phi = 2 * Math.PI * fract(i * GOLDEN);
  return Object.freeze([Math.sqrt(u) * Math.cos(phi), Math.sqrt(u) * Math.sin(phi), Math.sqrt(1 - u)]);
}));

/**
 * @param {number[]} point receiver position
 * @param {number[]} normal receiver normal
 * @param {number[]} receiverAlbedo linear RGB
 * @param {import('../conditions/shelterIndex.js').ShelterIndex} solids faces with
 *   `albedo` and `irradiance` (direct, linear RGB); a direct window source is not a face here
 * @returns {number[]} indirect diffuse radiance, linear RGB
 */
export function interiorBounce(point, normal, receiverAlbedo, solids, sourceFaceId = null) {
  const { tangent, bitangent } = tangentFrame(normal);
  const origin = point.map((c, k) => c + LIFT_M * normal[k]);
  const sum = [0, 0, 0];
  for (const [x, y, z] of BOUNCE_DIRECTIONS) {
    const d = [0, 1, 2].map(k => x * tangent[k] + y * bitangent[k] + z * normal[k]);
    const hit = solids.firstHit(origin, d, RANGE_M, sourceFaceId);
    if (!hit || !hit.face.solid) continue;
    const albedo = hit.face.albedo ?? [0, 0, 0];
    const irradiance = hit.face.irradiance ?? [0, 0, 0];
    for (let c = 0; c < 3; c += 1) sum[c] += albedo[c] * irradiance[c] / Math.PI;
  }
  return sum.map((s, c) => (s / RAYS) * receiverAlbedo[c]);
}
