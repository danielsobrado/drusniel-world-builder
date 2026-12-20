import * as THREE from 'three';
import { float, positionWorld, sin, smoothstep, vec2 } from 'three/tsl';
import { frameUniform as uniform } from '../../../render/FrameUniforms.js';
import { NOISE_WRAP_METRES } from '../StylizedNoiseNodes.js';
import { worldWindUniforms } from '../../weather/wind/worldWindState.js';
import { stormLevelUniform } from '../../weather/storm/stormGroundUniforms.js';
import { vegetationResponseUniform } from './vegetationResponse.js';

/**
 * V02: one moving field of sunlight. Every outdoor receiver projects its point along the sun
 * to the floor below it, then reads the crown-gap field at that floor point displaced by the
 * same regional wind, so a shaft crossing a fern, the trunk behind it and the soil is one
 * shape. Receiver-independent: no object seed, camera position or wall time.
 *
 *   q      = worldXZ − sunXZ · heightMetres / max(sunY, 0.25)
 *   a      = 2π · branchHz · t − along(canonical q) · alongRadiansPerMetre
 *   b      = 2π · leafHz · t − across(canonical q) · acrossRadiansPerMetre
 *   offset = saturate(strength / reference) · (dir · branchMetres · sin a + perp · leafMetres · sin b) · motion
 *   sample = wrap(canonical q + offset)
 *   motion = smoothstep(minSunY, fullSunY, sunY) · (1 − overcast)
 *
 * Large canonical coordinates never reach float32: the CPU reduces the floating origin's
 * share of each phase modulo 2π, and its share of the sample point modulo the noise wrap,
 * once a frame in doubles (`updateSunGapField`). Shaders only see render-space metres.
 */
const TAU = Math.PI * 2;

const mod = (value, period) => ((value % period) + period) % period;

/** Frame uniforms: phase bases and the wrapped origin offset. */
export const sunGapUniforms = Object.freeze({
  alongBase: uniform(0),
  acrossBase: uniform(0),
  originWrapped: uniform(new THREE.Vector2()),
});

/**
 * Once a frame, from the shared clock (`vegetationVisualTime`) and the wind pass's two
 * window centres (render → canonical offset). Doubles in, reduced values out.
 */
export function sunGapFrame({ seconds, originOffset, prevailing, gaps }) {
  const along = originOffset[0] * prevailing[0] + originOffset[1] * prevailing[1];
  const across = -originOffset[0] * prevailing[1] + originOffset[1] * prevailing[0];
  return {
    alongBase: mod(TAU * mod(gaps.branchHz * seconds, 1) - mod(along * gaps.alongRadiansPerMetre, TAU), TAU),
    acrossBase: mod(TAU * mod(gaps.leafHz * seconds, 1) - mod(across * gaps.acrossRadiansPerMetre, TAU), TAU),
    originWrapped: [mod(originOffset[0], NOISE_WRAP_METRES), mod(originOffset[1], NOISE_WRAP_METRES)],
  };
}

export function updateSunGapField(seconds, gaps) {
  const { windowCenter, windowCenterCanonical, prevailing } = worldWindUniforms;
  const frame = sunGapFrame({
    seconds,
    originOffset: [windowCenterCanonical.value.x - windowCenter.value.x, windowCenterCanonical.value.y - windowCenter.value.y],
    prevailing: [prevailing.value.x, prevailing.value.y],
    gaps,
  });
  sunGapUniforms.alongBase.value = frame.alongBase;
  sunGapUniforms.acrossBase.value = frame.acrossBase;
  sunGapUniforms.originWrapped.value.set(...frame.originWrapped);
  return frame;
}

const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** CPU reference of the whole chain, in canonical metres (doubles), for tests and QA. */
export function sunGapSampleCpu({ worldXZ, heightMetres, sun, seconds, prevailing, strength, referenceStrength, overcast = 0 }, gaps) {
  const h = Math.min(gaps.maxReceiverMetres, Math.max(0, heightMetres));
  const qx = worldXZ[0] - sun[0] * h / Math.max(sun[1], 0.25);
  const qz = worldXZ[1] - sun[2] * h / Math.max(sun[1], 0.25);
  const along = qx * prevailing[0] + qz * prevailing[1];
  const across = -qx * prevailing[1] + qz * prevailing[0];
  const a = TAU * gaps.branchHz * seconds - along * gaps.alongRadiansPerMetre;
  const b = TAU * gaps.leafHz * seconds - across * gaps.acrossRadiansPerMetre;
  const motion = smooth(gaps.minSunY, gaps.fullSunY, sun[1]) * (1 - overcast);
  const gain = Math.min(1, Math.max(0, strength / Math.max(referenceStrength, 1e-5))) * motion;
  const perp = [-prevailing[1], prevailing[0]];
  const ox = gain * (prevailing[0] * gaps.branchMetres * Math.sin(a) + perp[0] * gaps.leafMetres * Math.sin(b));
  const oz = gain * (prevailing[1] * gaps.branchMetres * Math.sin(a) + perp[1] * gaps.leafMetres * Math.sin(b));
  return { projected: [qx, qz], sample: [qx + ox, qz + oz], offset: [ox, oz], motion };
}

/**
 * TSL graph. `heightMetres` is the receiver's height over the floor in world metres (terrain
 * 0; rigid surfaces their Y minus the WSC ground; never normalised blade progress or
 * unscaled prototype Y). Returns the render-space projected point (for permission, without
 * motion), the sample point for the gap noise (render + wrapped origin + offset, wrapped
 * again by the field) and the motion fade (also the gap-opening fade).
 *
 * @param {{sunDirection: object}} sky
 */
export function sunGapSample(sky, { heightMetres = float(0), worldXZ = positionWorld.xz } = {}) {
  const gaps = key => vegetationResponseUniform(`gaps.${key}`);
  const sun = sky.sunDirection;
  const h = heightMetres.clamp(0, gaps('maxReceiverMetres'));
  const projected = worldXZ.sub(sun.xz.div(sun.y.max(0.25)).mul(h));
  const { prevailing, prevailingStrength, referenceStrength } = worldWindUniforms;
  const perp = vec2(prevailing.y.negate(), prevailing.x);
  const a = sunGapUniforms.alongBase.sub(projected.dot(prevailing).mul(gaps('alongRadiansPerMetre')));
  const b = sunGapUniforms.acrossBase.sub(projected.dot(perp).mul(gaps('acrossRadiansPerMetre')));
  const motion = smoothstep(gaps('minSunY'), gaps('fullSunY'), sun.y).mul(float(1).sub(stormLevelUniform.clamp(0, 1)));
  const gain = prevailingStrength.div(referenceStrength.max(1e-5)).clamp(0, 1).mul(motion);
  const offset = prevailing.mul(gaps('branchMetres').mul(sin(a))).add(perp.mul(gaps('leafMetres').mul(sin(b)))).mul(gain);
  const staticSample = projected.add(sunGapUniforms.originWrapped);
  return { projected, staticSample, offset, sample: staticSample.add(offset), motion };
}

