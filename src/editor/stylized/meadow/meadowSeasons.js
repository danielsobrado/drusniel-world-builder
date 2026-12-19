import { Vector3 } from 'three/webgpu';
import { fract, mix, smoothstep, vec3 } from 'three/tsl';
import { frameUniform } from '../../../render/FrameUniforms.js';

const seasons = new WeakMap();
const DRY_TINT = Object.freeze([1.2, 0.86, 0.62]);
const WINTER_TINT = Object.freeze([0.9, 0.93, 1.24]);

export function seasonalPigmentCpu(rgb, season, response) {
  return rgb.map((value, i) => value * (1 + (DRY_TINT[i] - 1) * season.y * response)
    * (1 + (WINTER_TINT[i] - 1) * season.z * response));
}

/** Bloom, straw and frost follow the simulation calendar, including pause and seek. */
export function setMeadowDay(target, day, daysPerYear) {
  if (!(daysPerYear > 0) || !Number.isFinite(day)) return target.set(0, 0, 0);
  const phase = day * Math.PI * 2 / daysPerYear;
  const wave = offset => Math.max(0, Math.cos(phase - offset)) ** 3;
  return target.set(wave(0), wave(Math.PI * 0.88), wave(Math.PI * 1.48));
}

export function meadowSeason(config) {
  if (!seasons.has(config)) {
    const days = config.seasonDays ?? 0;
    seasons.set(config, frameUniform(setMeadowDay(new Vector3(), 0, days)));
  }
  return seasons.get(config);
}

export function seasonalPigment(pigment, season, response) {
  const dry = mix(vec3(1), vec3(...DRY_TINT), season.y.mul(response));
  const winter = mix(vec3(1), vec3(...WINTER_TINT), season.z.mul(response));
  return pigment.mul(dry).mul(winter);
}

export function meadowBloom(rank, share, spring) {
  const roll = fract(rank.mul(0.324717957));
  return smoothstep(0, 0.02, share.sub(roll)).mul(spring);
}
