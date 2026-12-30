import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three/webgpu';
import { attribute, color, dot, float, mix, normalMap, positionView, smoothstep, texture, vec2, vec3 } from 'three/tsl';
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
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      const dx = height(x - 1, y) - height(x + 1, y);
      const dy = height(x, y - 1) - height(x, y + 1);
      const gain = 127 / Math.hypot(dx, dy, 0.4);
      pixels[i] = 128 + gain * dx;
      pixels[i + 1] = 128 + gain * dy;
      pixels[i + 2] = 128 + gain * 0.4;
      pixels[i + 3] = Math.round(255 * Math.min(1, height(x, y) * 2.5));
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

export function townPigment(base, family, palette, joints, cavity) {
  let result = base;
  const target = finish.palette && pigmentFor(palette, family);
  if (target) {
    const tint = color(target);
    const chroma = tint.div(dot(tint, LUMA).max(0.02)).clamp(0.45, 1.8);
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
