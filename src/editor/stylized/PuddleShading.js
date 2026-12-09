import { Color } from 'three/webgpu';
import {
  Fn, If, cameraPosition, cameraViewMatrix, clamp, dot, float, floor, fract, length, mix, normalize, oneMinus, positionWorld, pow, select,
  smoothstep, time, vec2, vec3, vec4,
} from 'three/tsl';

import { surfaceWetnessUniform } from '../weather/surfaceWetness.js';
import { stormRainUniform } from '../weather/storm/stormGroundUniforms.js';
import { skyLightUniforms } from './sky/skyLight.js';

/** Metres per ripple cell: one ring per cell (storm plan §5.1). */
const RIPPLE_CELL = 0.5;
/** Wetness below which no puddle stands, so a dry frame skips the whole block. */
const PUDDLE_WETNESS = 0.45;
/** Roughness of standing water: near mirror, short of aliasing the sun. */
export const PUDDLE_ROUGHNESS = 0.04;
/** The sky ponds reflect (StylizedWaterMaterial), horizon to zenith, before the look's tint. */
const SKY_HORIZON = new Color('#81a8b4');
const SKY_ZENITH = new Color('#38658a');

/** Water's Fresnel (Schlick, F0 0.02) for the cosine between view and surface normal. */
export function waterFresnel(cosine) {
  return pow(oneMinus(clamp(cosine, 0, 1)), 5).mul(0.98).add(0.02);
}

function hash(cell) {
  return fract(cell.dot(vec2(12.9898, 78.233)).sin().mul(43758.5453));
}

/**
 * Standing water after rain on flat, hollow ground (storm plan §5.1): near-mirror
 * smooth and facing straight up, so the sun glints through the existing lighting,
 * and the current look's sky shows in it by water's Fresnel — no reflection
 * pass, no viewport texture. Its darkening is the rain wetness's, under one floor.
 * Puddles open in the deepest hollows first and spread as the ground soaks
 * (`surfaceWetnessUniform`), then shrink back as it dries. While rain falls,
 * one ring per 0.5 m cell spreads across them.
 *
 * @param {object} options
 * @param {Node} options.shape baked slope (r, tan) and curvature (g)
 * @param {Node} options.exposure 0..1 open to the rain (not snowed, not under canopy)
 * @param {Node} options.water 0..1 open water or shoreline, which take no puddles
 * @param {Node} options.worldXZ wrapped world metres
 * @param {Node} options.poolNoise 0..1 metre-scale variation in where water collects
 * @param {object} [options.field] the wetness field's sample (RainWetnessShading `field`);
 *   without it, puddles follow the global wetness as before the field existed
 */
export const puddleRippleTilt = Fn(([worldXZ, rippleTime, rainIntensity]) => {
  const p = worldXZ.div(RIPPLE_CELL).toVar();
  const cell = floor(p).toVar();
  const seed = hash(cell).toVar();
  const timeline = rippleTime.mul(rainIntensity.mul(1.2).add(0.4)).add(seed).toVar();
  const impact = fract(seed.add(floor(timeline).mul(0.618034))).toVar();
  const variation = fract(impact.mul(7.13)).toVar();
  const offset = fract(p).sub(0.5).sub(vec2(impact, variation).sub(0.5).mul(0.18)).toVar();
  const age = fract(timeline).toVar();
  const distance = length(offset).toVar();
  const dir = offset.div(distance.max(1e-3)).toVar();
  const warp = dir.x.mul(dir.y).mul(impact.sub(0.5)).mul(0.5).add(1);
  // Keep the widest crest inside its cell, including the centre offset and warp.
  const radius = age.mul(mix(0.17, 0.30, impact));
  const width = mix(0.025, 0.05, variation);
  const ring = oneMinus(smoothstep(0, width, distance.mul(warp).sub(radius).abs()));
  const life = smoothstep(0, 0.08, age).mul(oneMinus(age));
  return dir.mul(ring).mul(life).mul(mix(0.14, 0.43, impact));
}).setLayout({
  name: 'puddleRippleTilt',
  type: 'vec2',
  inputs: [
    { name: 'worldXZ', type: 'vec2' },
    { name: 'rippleTime', type: 'float' },
    { name: 'rainIntensity', type: 'float' },
  ],
});

export function createPuddleShading({ shape, exposure, water, worldXZ, poolNoise, field = null }) {
  const mask = Fn(() => {
    const result = float(0).toVar();
    If((field ? field.puddleClock : surfaceWetnessUniform).greaterThan(PUDDLE_WETNESS), () => {
      const flat = oneMinus(smoothstep(0.08, 0.22, shape.r));
      const hollow = smoothstep(0.47, 0.56, clamp(shape.g.mul(8).add(0.5), 0, 1));
      const basin = flat.mul(hollow).mul(exposure).mul(oneMinus(water));
      const spread = field ? field.puddle : smoothstep(PUDDLE_WETNESS, 0.9, surfaceWetnessUniform);
      // The field tells us how far the hollow has filled. Finer variation
      // breaks long, shallow dips such as roadside gutters into separate pools.
      const pockets = smoothstep(0.32, 0.63, poolNoise);
      const fillEdge = oneMinus(spread).add(oneMinus(pockets).mul(0.3));
      result.assign(smoothstep(fillEdge, fillEdge.add(0.18), basin).mul(pockets));
    });
    return result;
  })().toVar('puddle');

  // World-space normal tilt from the rings, zero when dry or between drops.
  const ripple = Fn(() => {
    const result = vec2(0).toVar();
    If(stormRainUniform.greaterThan(0.01).and(mask.greaterThan(0)), () => {
      result.assign(puddleRippleTilt(worldXZ, time, stormRainUniform));
    });
    return result;
  })().toVar('puddleRipple');

  // The sky in the water, lit by the current look. The scene's environment map
  // is a fixed sunny HDR dimmed with the light, so under a storm a mirror-smooth
  // puddle reflected almost nothing and read as a hole in the ground.
  const reflection = Fn(() => {
    const result = vec3(0).toVar();
    If(mask.greaterThan(0), () => {
      const toEye = normalize(cameraPosition.sub(positionWorld));
      const surface = normalize(vec3(ripple.x, 1, ripple.y));
      const reflected = toEye.negate().reflect(surface);
      const sky = mix(vec3(SKY_HORIZON.r, SKY_HORIZON.g, SKY_HORIZON.b), vec3(SKY_ZENITH.r, SKY_ZENITH.g, SKY_ZENITH.b),
        smoothstep(0, 0.7, reflected.y));
      result.assign(sky.mul(skyLightUniforms.reflectionTint).mul(skyLightUniforms.brightness)
        .mul(waterFresnel(dot(toEye, surface))).mul(mask));
    });
    return result;
  })();

  return {
    mask,
    /** Emissive radiance of the reflected sky; zero off the puddles. */
    reflection,
    apply(roughness) {
      return mix(roughness, float(PUDDLE_ROUGHNESS), mask);
    },
    /** @param {Node} normal view-space surface normal */
    normal(normal) {
      const up = cameraViewMatrix.mul(vec4(normalize(vec3(ripple.x, 1, ripple.y)), 0)).xyz;
      // Untouched off the puddles: renormalizing the terrain's normal shifted dry shading.
      return select(mask.greaterThan(0), normalize(mix(normal, up, mask)), normal);
    },
  };
}
