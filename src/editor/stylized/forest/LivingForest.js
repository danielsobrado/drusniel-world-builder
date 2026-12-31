export const COVER = 0, ROOT = 1, AGE = 2, DISTURBANCE = 3;
export const MOISTURE = 4, SKY = 5, LITTER = 6, WIND = 7;
const CHANNELS = 8;
const clamp = x => Math.max(0, Math.min(x, 1));
const byte = x => Math.round(255 * clamp(x));

function interpolate(data, stride, size, x, z, channel) {
  const left = Math.floor(x), top = Math.floor(z);
  const right = Math.min(size - 1, left + 1), bottom = Math.min(size - 1, top + 1);
  const a = x - left, b = z - top;
  return (1 - b) * ((1 - a) * data[(top * size + left) * stride + channel]
    + a * data[(top * size + right) * stride + channel])
    + b * ((1 - a) * data[(bottom * size + left) * stride + channel]
    + a * data[(bottom * size + right) * stride + channel]);
}

export function sampleLiving(tile, x, z, channel) {
  const { size, west, north, span, data } = tile;
  return interpolate(data, CHANNELS, size, clamp((x - west) / span) * (size - 1),
    clamp((north - z) / span) * (size - 1), channel) / 255;
}

// Rasterize only the bounding square of each crown. The halo supplies the four sky rays.
export function buildLivingForest({ chunkX, chunkZ, span, trees, climate, stride = 3, samples, settings }) {
  const { size, opacity, skyReach, distribution } = settings;
  const step = span / (size - 1), pad = Math.ceil(skyReach / step);
  const width = size + 2 * pad;
  const cover = new Float32Array(width * width);
  const roots = new Float32Array(width * width);
  const age = new Float32Array(width * width);
  const west = chunkX * span, north = -chunkZ * span;
  for (const { x, z, crown, root, maturity } of trees) {
    const cx = (x - west) / step + pad, cz = (north - z) / step + pad;
    const reach = Math.max(crown, root) / step;
    const endX = Math.min(width - 1, Math.floor(cx + reach));
    const endZ = Math.min(width - 1, Math.floor(cz + reach));
    for (let j = Math.max(0, Math.ceil(cz - reach)); j <= endZ; j++) {
      for (let i = Math.max(0, Math.ceil(cx - reach)); i <= endX; i++) {
        const d2 = ((i - cx) ** 2 + (j - cz) ** 2) * step * step;
        const k = j * width + i;
        if (d2 < crown * crown) {
          const weight = Math.sqrt(1 - d2 / (crown * crown));
          cover[k] += (1 - cover[k]) * weight * opacity;
          age[k] = Math.max(age[k], weight * maturity);
        }
        if (d2 < root * root) roots[k] = Math.max(roots[k], (1 - d2 / (root * root)) ** 2);
      }
    }
  }
  const data = new Uint8Array(size * size * CHANNELS);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = (j + pad) * width + i + pad, p = (j * size + i) * CHANNELS;
    const u = i / (size - 1) * (samples - 1), v = j / (size - 1) * (samples - 1);
    const moisture = interpolate(climate, stride, samples, u, v, 0);
    const litterGain = stride > 3 ? interpolate(climate, stride, samples, u, v, 3) : 0;
    const windShift = stride > 3 ? interpolate(climate, stride, samples, u, v, 4) : 0;
    const slope = interpolate(climate, stride, samples, u, v, 1);
    const disturbed = interpolate(climate, stride, samples, u, v, 2);
    const ring = (cover[k - pad] + cover[k + pad] + cover[k - pad * width] + cover[k + pad * width]) / 4;
    const shelter = cover[k] * (1 - settings.skyMix) + ring * settings.skyMix;
    data[p + COVER] = byte(cover[k]);
    data[p + ROOT] = byte(roots[k]);
    data[p + AGE] = byte(age[k]);
    data[p + DISTURBANCE] = byte(disturbed);
    data[p + MOISTURE] = byte(moisture);
    data[p + SKY] = byte(1 - shelter * (1 + slope * settings.slopeShelter));
    data[p + LITTER] = byte(cover[k] * (1 - slope) * (1 - disturbed) * (1 + litterGain));
    data[p + WIND] = byte((1 - ring) * (1 - cover[k] * settings.windShelter) + windShift * shelter);
  }
  return { size, span, west, north, data, distribution };
}

export function paintSky(pixels, size, tile) {
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    pixels[(j * size + i) * 4 + 3] = Math.round(interpolate(tile.data, CHANNELS, tile.size,
      i / (size - 1) * (tile.size - 1), j / (size - 1) * (tile.size - 1), SKY));
  }
}

export function livingAtSlot(slot) {
  const entry = slot?.livingForest;
  return entry && entry.page === slot.page && entry.revision === slot.pageRevision
    && entry.key === slot.descriptor?.key ? entry.tile : null;
}

export function grassFloor(tile, x, z, floor) {
  const { recovery, thinning, roots } = tile.distribution;
  const cover = sampleLiving(tile, x, z, COVER);
  const opening = recovery * (1 - cover) * (1 - sampleLiving(tile, x, z, DISTURBANCE));
  return (floor + (1 - floor) * opening) * (1 - thinning * cover) * (1 - roots * sampleLiving(tile, x, z, ROOT));
}

export function flowerFloor(tile, x, z, floor) {
  const cover = sampleLiving(tile, x, z, COVER);
  const edge = 4 * cover * (1 - cover);
  const { flowers, thinning } = tile.distribution;
  return (floor + (1 - floor) * edge * flowers) * (1 - thinning * cover ** 2)
    * (1 - sampleLiving(tile, x, z, DISTURBANCE));
}

export function fernGate(tile, x, z, gate) {
  const dampShade = sampleLiving(tile, x, z, MOISTURE) * (1 - sampleLiving(tile, x, z, SKY));
  return (gate + (1 - gate) * dampShade * tile.distribution.ferns)
    * (1 - sampleLiving(tile, x, z, DISTURBANCE));
}

export function paintDeposits(pixels, size, tile, strength) {
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = (j * size + i) * 4 + 2;
    const organic = size === tile.size ? tile.data[(j * size + i) * CHANNELS + LITTER]
      : interpolate(tile.data, CHANNELS, tile.size, i / (size - 1) * (tile.size - 1),
        j / (size - 1) * (tile.size - 1), LITTER);
    pixels[k] = Math.max(pixels[k], Math.round(organic * strength));
  }
}

export function debrisGate(tile, { x, z }, kind, habitat, settings) {
  const free = 1 - sampleLiving(tile, x, z, DISTURBANCE);
  const litter = sampleLiving(tile, x, z, LITTER);
  if (kind === 'leafLitter') return free * litter;
  if (kind !== 'fallenBranch' && kind !== 'fallenLog' && kind !== 'stump') return free;
  if ((habitat?.slope ?? 0) > settings.slopeLimit) return 0;
  const mature = sampleLiving(tile, x, z, AGE);
  const clear = 1 - sampleLiving(tile, x, z, ROOT);
  return free * clear * (settings.deadwoodOpen + (1 - settings.deadwoodOpen) * Math.sqrt(mature * litter));
}
