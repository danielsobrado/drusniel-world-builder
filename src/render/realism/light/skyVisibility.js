// P4 directional sky visibility (05-light-transport, "Visibility calculation"): 16
// golden-angle hemisphere directions traced 24 m against the P3 barrier index and the
// terrain, giving openness, bent normal, V and confidence, plus the mean albedo of the
// first opaque hits for the built-receiver hue transfer.

const RAY_COUNT = 16;
const GOLDEN = 0.6180339887498949;
const LIFT_M = 0.04;
const RANGE_M = 24;
const TERRAIN_STEPS_M = Object.freeze([0.5, 1, 2, 4, 8, 12, 16, 20, 24]);
const TERRAIN_MARGIN_M = 0.02;

const fract = x => x - Math.floor(x);
const normalize = v => {
  const length = Math.hypot(v[0], v[1], v[2]);
  return length > 1e-12 ? v.map(c => c / length) : null;
};

/** The 16 fixed upper-hemisphere directions. */
export const SKY_DIRECTIONS = Object.freeze(Array.from({ length: RAY_COUNT }, (_, i) => {
  const y = (i + 0.5) / RAY_COUNT;
  const phi = 2 * Math.PI * fract(i * GOLDEN);
  const r = Math.sqrt(1 - y * y);
  return Object.freeze([Math.cos(phi) * r, y, Math.sin(phi) * r]);
}));

/**
 * Fold weighted ray results into the transfer: [open, B, V, confidence].
 * @param {{ d: number[], w: number, known: boolean, clear: boolean }[]} rays
 */
export function foldTransfer(rays, Ng) {
  let all = 0;
  let known = 0;
  let clearWeight = 0;
  const bent = [0, 0, 0];
  for (const ray of rays) {
    all += ray.w;
    if (!ray.known) continue;
    known += ray.w;
    if (!ray.clear) continue;
    clearWeight += ray.w;
    for (let k = 0; k < 3; k += 1) bent[k] += ray.w * ray.d[k];
  }
  if (known <= 0) return { open: 1, B: [...Ng], V: 1, confidence: 0 };
  const open = clearWeight / Math.max(known, 1e-6);
  const B = open >= 1 ? [...Ng] : normalize(bent) ?? [...Ng];
  return { open, B, V: 0.18 + 0.82 * open, confidence: known / Math.max(1e-6, all) };
}

/**
 * Trace one receiver.
 * @param {number[]} point canonical metres
 * @param {number[]} Ng geometric normal (up for ground texels)
 * @param {{ index: import('../conditions/shelterIndex.js').ShelterIndex,
 *   terrainHeight: (x: number, z: number) => number|null, sourceFaceId?: string }} scene
 */
export function traceSkyTransfer(point, Ng, { index, terrainHeight, sourceFaceId = null }) {
  const origin = point.map((c, k) => c + LIFT_M * Ng[k]);
  const rays = [];
  const colour = [0, 0, 0];
  let colourWeight = 0;
  for (const d of SKY_DIRECTIONS) {
    const w = Math.max(0, d[0] * Ng[0] + d[1] * Ng[1] + d[2] * Ng[2]);
    if (w === 0) continue;
    const hit = index.firstHit(origin, d, RANGE_M, sourceFaceId);
    let known = hit !== undefined;
    let blockedAt = hit ? hit.t : Infinity;
    for (const step of TERRAIN_STEPS_M) {
      if (step >= blockedAt) break;
      const y = terrainHeight(origin[0] + d[0] * step, origin[2] + d[2] * step);
      if (y === null || y === undefined) {
        known = false;
        break;
      }
      if (y > origin[1] + d[1] * step + TERRAIN_MARGIN_M) {
        blockedAt = step;
        known = true;
        break;
      }
    }
    // A known nearer blocker ends the ray even if a farther sample is unknown.
    if (hit && blockedAt === hit.t) known = true;
    const clear = known && blockedAt === Infinity;
    rays.push({ d, w, known, clear });
    if (hit && blockedAt === hit.t && hit.face.albedo) {
      const k = w / (1 + (hit.t / 6) ** 2);
      for (let c = 0; c < 3; c += 1) colour[c] += k * hit.face.albedo[c];
      colourWeight += k;
    }
  }
  const transfer = foldTransfer(rays, Ng);
  return { ...transfer, wallColour: colourWeight > 0 ? colour.map(c => c / colourWeight) : null };
}

const unorm8 = v => Math.round(Math.min(1, Math.max(0, v)) * 255);

/** RGBA8 [open, .5+.5Bx, .5+.5Bz, confidence]; By is recovered by square root. */
export function packTransfer({ open, B, confidence }) {
  return [unorm8(open), unorm8(0.5 + 0.5 * B[0]), unorm8(0.5 + 0.5 * B[2]), unorm8(confidence)];
}

export function decodeTransfer(bytes) {
  const x = bytes[1] / 127.5 - 1;
  const z = bytes[2] / 127.5 - 1;
  const B = normalize([x, Math.sqrt(Math.max(0, 1 - x * x - z * z)), z]) ?? [0, 1, 0];
  const open = bytes[0] / 255;
  return { open, B, V: 0.18 + 0.82 * open, confidence: bytes[3] / 255 };
}
