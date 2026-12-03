import { CatchmentPriorityQueue } from './CatchmentPriorityQueue.js';

const MAX_LONG_EDGE = 512;
const DX = [-1, 0, 1, -1, 1, -1, 0, 1];
const DZ = [-1, -1, -1, 0, 0, 1, 1, 1];

export function resolveCatchmentConfig(raw = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid catchment configuration.');
  const config = {
    longEdge: raw.longEdge ?? 256,
    referenceAreaKm2: raw.referenceAreaKm2 ?? 100,
    incisionGain: raw.incisionGain ?? 0.5,
  };
  if (!Number.isSafeInteger(config.longEdge) || config.longEdge < 16 || config.longEdge > MAX_LONG_EDGE
      || !Number.isFinite(config.referenceAreaKm2) || config.referenceAreaKm2 <= 0
      || !Number.isFinite(config.incisionGain) || config.incisionGain < 0 || config.incisionGain > 2) {
    throw new Error('Invalid catchment resolution, reference area or incision gain.');
  }
  return Object.freeze(config);
}

/**
 * Priority-flood receivers route through depressions and flats without changing
 * the canonical elevation. Water and map-edge cells are terminal outlets.
 */
export function solveCatchmentGrid(elevation, water, width, height) {
  const length = width * height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 2 || height < 2
      || width > MAX_LONG_EDGE || height > MAX_LONG_EDGE
      || elevation.length !== length || water.length !== length) {
    throw new Error('Invalid catchment grid.');
  }
  const receiver = new Int32Array(length).fill(-1);
  const seen = new Uint8Array(length);
  const filled = new Float64Array(length);
  const order = new Int32Array(length);
  const area = new Uint32Array(length);
  const heap = new CatchmentPriorityQueue(filled);
  for (let i = 0; i < length; i += 1) {
    const h = elevation[i];
    if (!Number.isFinite(h)) throw new Error('Non-finite catchment elevation.');
    area[i] = water[i] ? 0 : 1;
    const x = i % width;
    const z = Math.floor(i / width);
    if (water[i] || x === 0 || z === 0 || x === width - 1 || z === height - 1) {
      seen[i] = 1;
      filled[i] = h;
      heap.push(i);
    }
  }

  let count = 0;
  while (heap.size > 0) {
    const current = heap.pop();
    order[count++] = current;
    const x = current % width;
    const z = Math.floor(current / width);
    for (let k = 0; k < DX.length; k += 1) {
      const nx = x + DX[k];
      const nz = z + DZ[k];
      if (nx < 0 || nx >= width || nz < 0 || nz >= height) continue;
      const next = nz * width + nx;
      if (seen[next]) continue;
      seen[next] = 1;
      receiver[next] = current;
      filled[next] = Math.max(elevation[next], filled[current]);
      heap.push(next);
    }
  }
  for (let i = count - 1; i >= 0; i -= 1) {
    const index = order[i];
    const target = receiver[index];
    if (target >= 0) area[target] += area[index];
  }
  return { receiver, area };
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** Immutable world-coordinate drainage prior shared by every regional bake. */
export function buildCanonicalCatchmentField({ minX, minZ, maxX, maxZ, atlasWidth, atlasHeight,
  sampleElevation, isWater, config }) {
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  if (![minX, minZ, maxX, maxZ].every(Number.isFinite) || !(spanX > 0 && spanZ > 0)
      || !Number.isSafeInteger(atlasWidth) || atlasWidth < 1
      || !Number.isSafeInteger(atlasHeight) || atlasHeight < 1) {
    throw new Error('Invalid canonical catchment extent.');
  }
  const longest = Math.max(atlasWidth, atlasHeight);
  const width = Math.max(2, Math.min(atlasWidth, Math.round(atlasWidth / longest * config.longEdge)));
  const height = Math.max(2, Math.min(atlasHeight, Math.round(atlasHeight / longest * config.longEdge)));
  const dx = spanX / width;
  const dz = spanZ / height;
  const elevation = new Float64Array(width * height);
  const water = new Uint8Array(elevation.length);
  for (let z = 0; z < height; z += 1) {
    for (let x = 0; x < width; x += 1) {
      const wx = minX + (x + 0.5) * dx;
      const wz = minZ + (z + 0.5) * dz;
      const i = z * width + x;
      elevation[i] = sampleElevation(wx, wz);
      water[i] = isWater(wx, wz) ? 1 : 0;
    }
  }
  const { area } = solveCatchmentGrid(elevation, water, width, height);
  const signal = new Float32Array(area.length);
  const cellAreaKm2 = dx * dz / 1e6;
  const reference = Math.log1p(config.referenceAreaKm2);
  for (let i = 0; i < signal.length; i += 1) {
    if (water[i]) continue;
    signal[i] = clamp(Math.log1p(Math.max(0, area[i] - 1) * cellAreaKm2) / reference, 0, 1);
  }
  return {
    width, height,
    sample(x, z) {
      if (x < minX || x > maxX || z < minZ || z > maxZ) return 0;
      const gx = clamp((x - minX) / dx - 0.5, 0, width - 1);
      const gz = clamp((z - minZ) / dz - 0.5, 0, height - 1);
      const x0 = Math.floor(gx), x1 = Math.min(x0 + 1, width - 1);
      const z0 = Math.floor(gz), z1 = Math.min(z0 + 1, height - 1);
      const fx = gx - x0, fz = gz - z0;
      const top = signal[z0 * width + x0] * (1 - fx) + signal[z0 * width + x1] * fx;
      const bottom = signal[z1 * width + x0] * (1 - fx) + signal[z1 * width + x1] * fx;
      return top * (1 - fz) + bottom * fz;
    },
  };
}
