import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three/webgpu';
import { attribute, dot, float, mix, normalMap, positionView, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { finish, pigmentFor, town } from '../../config/VisualFinish.js';

const SIZE = 64;
const ROWS = 4;
const reliefMaps = new Map();
const LUMA = vec3(0.2126, 0.7152, 0.0722);

export function reliefMap(roof) {
  if (reliefMaps.has(roof)) return reliefMaps.get(roof);
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  const unit = x => x - Math.floor(x);
  function height(x, y) {
    const u = x / SIZE, v = y / SIZE;
    if (!roof) return Math.sin(Math.PI * unit(v)) + 0.012 * Math.sin(2 * Math.PI * (u + 11 * v));
    const row = Math.floor(v * ROWS);
    const course = unit(row / ROWS);
    const s = unit(u * ROWS + row * 0.5 + 0.06 * Math.sin(course * Math.PI * 2));
    const t = unit(v * ROWS);
    return (0.45 + 0.55 * t) * Math.min(1, s * 14, (1 - s) * 14, t * 12, (1 - t) * 12);
  }
  // Pad by one texel so adjacent slopes reuse precisely the same height samples.
  const stride = SIZE + 2;
  const heights = new Float64Array(stride * stride);
  for (let y = 0; y < stride; y++) {
    for (let x = 0; x < stride; x++) heights[y * stride + x] = height(x - 1, y - 1);
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      const center = (y + 1) * stride + x + 1;
      const dx = heights[center - 1] - heights[center + 1];
      const dy = heights[center - stride] - heights[center + stride];
      const gain = 127 / Math.hypot(dx, dy, 0.4);
      pixels[i] = 128 + gain * dx;
      pixels[i + 1] = 128 + gain * dy;
      pixels[i + 2] = 128 + gain * 0.4;
      pixels[i + 3] = Math.round(255 * Math.min(1, heights[center] * 2.5));
    }
  }
  const map = new DataTexture(pixels, SIZE, SIZE);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  reliefMaps.set(roof, map);
  return map;
}

const pigments = new Map();
function chromaFor(target) {
  if (!pigments.has(target)) {
    const { r, g, b } = new Color(target);
    const value = Math.max(0.02, r * 0.2126 + g * 0.7152 + b * 0.0722);
    pigments.set(target, vec3(...[r, g, b].map(channel => Math.min(1.8, Math.max(0.45, channel / value)))));
  }
  return pigments.get(target);
}

export function townPigment(base, family, palette, joints, cavity) {
  let result = base;
  const target = finish.palette && pigmentFor(palette, family);
  if (target) {
    const chroma = chromaFor(target);
    result = mix(base, chroma.mul(dot(base, LUMA)), town.grade);
  }
  if (finish.craft && joints) result = result.mul(vec3(...town.joint));
  if (finish.craft && cavity && (family === 'stone' || family === 'timber')) {
    const worn = smoothstep(0.62, 1, cavity).mul(town.wear);
    result = mix(result, vec3(dot(result, LUMA)), worn);
  }
  return result;
}

export function surfaceRelief(roof, base) {
  const sample = texture(reliefMap(roof));
  const active = attribute('houseRelief', 'float').mul(smoothstep(...town.fade, positionView.length()).oneMinus());
  const slope = normalMap(sample, vec2(1));
  const amount = active.mul(roof ? town.relief : town.timber);
  return {
    normal: mix(base, slope, amount).normalize(),
    gain: mix(float(1), sample.a, amount),
    roughness: sample.a.oneMinus().mul(amount),
  };
}
