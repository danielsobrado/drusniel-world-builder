import * as THREE from 'three/webgpu';
import { mixSeed } from '../workshop/ProceduralRandom.js';

/**
 * Shared procedural PBR texture sets (normal + packed ARM) for settlement and
 * workshop detail materials that don't have photographed town surface sets:
 * - Forged hammered iron (hinges, lanterns, brackets, chains, rivets)
 * - Woven weathered medieval canvas (shop awnings, banners)
 * - Hand-blown rippled lantern glass
 *
 * Lazily created once and reused across every material so they cost a fixed
 * tiny texture budget with zero per-building duplication.
 */

function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function makeTexture(data, size, colorSpace = THREE.NoColorSpace) {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.generateMipmaps = true; // DataTexture defaults to false: a mip filter without mips aliases
  tex.userData.sharedSurface = true;
  tex.needsUpdate = true;
  return tex;
}

/** Build a tileable tangent-space normal map from a scalar height field `h(x, y)` in [0, 1]. */
function normalMapFromHeight(size, heightAt, strength = 2.4) {
  const data = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      heights[y * size + x] = heightAt(x, y, size);
    }
  }
  const sample = (x, y) => heights[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * size + x) * 4;
      data[idx] = clampByte((nx * inv * 0.5 + 0.5) * 255);
      data[idx + 1] = clampByte((ny * inv * 0.5 + 0.5) * 255);
      data[idx + 2] = clampByte((nz * inv * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  return { normal: makeTexture(data, size, THREE.NoColorSpace), heights };
}

/** Smooth tileable value noise at integer frequency `freq`. */
function tileNoise(u, v, freq, seed) {
  const x = u * freq;
  const y = v * freq;
  const x0 = Math.floor(x) % freq;
  const y0 = Math.floor(y) % freq;
  const x1 = (x0 + 1) % freq;
  const y1 = (y0 + 1) % freq;
  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const hash = (ix, iy) => ((mixSeed(seed + iy * 397, ix * 613) & 1023) / 1023);
  const a = hash(x0, y0);
  const b = hash(x1, y0);
  const c = hash(x0, y1);
  const d = hash(x1, y1);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

/** Tileable cellular Voronoi distance for hand-forged hammer dimples. */
function hammerDimple(u, v, cells, seed) {
  const gx = u * cells;
  const gy = v * cells;
  const cx = Math.floor(gx);
  const cy = Math.floor(gy);
  let best = 1.5;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const ix = ((cx + dx) % cells + cells) % cells;
      const iy = ((cy + dy) % cells + cells) % cells;
      const ox = ((mixSeed(seed + iy * 193, ix * 727) & 1023) / 1023);
      const oy = ((mixSeed(seed + iy * 541 + 17, ix * 283) & 1023) / 1023);
      const px = cx + dx + ox;
      const py = cy + dy + oy;
      const dist = Math.hypot(gx - px, gy - py);
      if (dist < best) best = dist;
    }
  }
  return Math.min(1, best * 1.15);
}

let cachedIron = null;
let cachedCanvas = null;
let cachedGlass = null;

/**
 * Hand-forged hammered iron PBR maps:
 * - `normal`: soft hammer-peen dimples + directional anvil brush + micro-pitting
 * - `arm`: R = forge-scale cavity AO, G = hammered roughness (burnished peaks ~0.34, scale pits ~0.68), B = metalness (0.85)
 */
export function getForgedIronPbrMaps() {
  if (cachedIron) return cachedIron;
  const size = 128;
  const { normal, heights } = normalMapFromHeight(size, (x, y, s) => {
    const u = x / s;
    const v = y / s;
    const dimples = hammerDimple(u, v, 8, 4109);
    const fine = tileNoise(u, v, 24, 8821);
    const brush = tileNoise(u, v * 4, 8, 1297); // 8 cycles across, 32 down: integer on both axes so it tiles
    const pits = tileNoise(u, v, 32, 5503);
    return dimples * 0.55 + fine * 0.2 + brush * 0.15 + (pits < 0.16 ? -0.18 : 0);
  }, 2.6);

  const armData = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i += 1) {
    const h = Math.max(0, Math.min(1, heights[i]));
    const ao = 0.62 + h * 0.38;
    const roughness = 0.68 - h * 0.34;
    const metalness = 0.72 + h * 0.22;
    const idx = i * 4;
    armData[idx] = clampByte(ao * 255);
    armData[idx + 1] = clampByte(roughness * 255);
    armData[idx + 2] = clampByte(metalness * 255);
    armData[idx + 3] = 255;
  }
  cachedIron = Object.freeze({ normal, arm: makeTexture(armData, size, THREE.NoColorSpace) });
  return cachedIron;
}

/**
 * Heavy medieval woven linen/canvas PBR maps:
 * - `normal`: crisp warp-and-weft thread relief + broad soft fabric creases
 * - `arm`: R = weave pocket AO, G = matte fabric roughness (0.82–0.96), B = 0
 */
export function getWovenCanvasPbrMaps() {
  if (cachedCanvas) return cachedCanvas;
  const size = 128;
  const { normal, heights } = normalMapFromHeight(size, (x, y, s) => {
    const u = x / s;
    const v = y / s;
    const warp = Math.sin(u * Math.PI * 32) * 0.5 + 0.5;
    const weft = Math.sin(v * Math.PI * 32) * 0.5 + 0.5;
    const weave = (warp * 0.5 + weft * 0.5) * 0.38;
    const crease = tileNoise(u, v, 4, 7123) * 0.48 + tileNoise(u, v, 12, 3319) * 0.14;
    return weave + crease;
  }, 2.1);

  const armData = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i += 1) {
    const h = Math.max(0, Math.min(1, heights[i]));
    const ao = 0.76 + h * 0.24;
    const roughness = 0.95 - h * 0.13;
    const idx = i * 4;
    armData[idx] = clampByte(ao * 255);
    armData[idx + 1] = clampByte(roughness * 255);
    armData[idx + 2] = 0;
    armData[idx + 3] = 255;
  }
  cachedCanvas = Object.freeze({ normal, arm: makeTexture(armData, size, THREE.NoColorSpace) });
  return cachedCanvas;
}

/**
 * Hand-blown seeded/rippled medieval glass PBR maps for lantern glazing:
 * - `normal`: gentle organic wavy ripples and tiny air-bubble seed distortions
 * - `arm`: R = 1, G = glossy-to-frosted glass roughness (0.18–0.38), B = 0
 */
export function getRippledGlassPbrMaps() {
  if (cachedGlass) return cachedGlass;
  const size = 128;
  const { normal, heights } = normalMapFromHeight(size, (x, y, s) => {
    const u = x / s;
    const v = y / s;
    const ripple = tileNoise(u, v, 6, 9901) * 0.65 + tileNoise(u, v, 16, 4421) * 0.35;
    return ripple;
  }, 1.5);

  const armData = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i += 1) {
    const h = Math.max(0, Math.min(1, heights[i]));
    const idx = i * 4;
    armData[idx] = 255;
    armData[idx + 1] = clampByte((0.36 - h * 0.18) * 255);
    armData[idx + 2] = 0;
    armData[idx + 3] = 255;
  }
  cachedGlass = Object.freeze({ normal, arm: makeTexture(armData, size, THREE.NoColorSpace) });
  return cachedGlass;
}
