import {
  float, int, mix, normalView, normalWorld, positionGeometry, positionView, positionViewDirection,
  smoothstep, texture, varying, vec2, vec3,
} from 'three/tsl';
import { closeControl } from './closeFoliageSettings.js';
import { frameUniform } from '../../../render/FrameUniforms.js';
import { acquireWorldNoise } from '../worldNoise.js';
import { WORLD_NOISE_LAYERS } from '../worldNoiseLayout.js';

const defaults = Object.freeze({
  wrap: 1, transmission: 1, rim: 1, skyScatter: 0, skyGradient: 0, clusterContrast: 0, atlasSoftness: 0,
});
const controls = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, frameUniform(value)]));

export function configureCrownLighting(settings = {}) {
  if (!settings || typeof settings !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(settings))) {
    throw new Error('Invalid crownLighting: expected a mapping.');
  }
  const resolved = { ...defaults, ...settings };
  for (const [key, value] of Object.entries(resolved)) {
    if (!Object.hasOwn(defaults, key) || !Number.isFinite(value) || value < 0 || value > 1) {
      throw new Error(`Invalid crownLighting.${key}: expected a known control in [0, 1].`);
    }
  }
  for (const [key, value] of Object.entries(resolved)) controls[key].value = value;
}

/** Scale the live lobes before snow. The atlas also contains bark, which receives no leaf wrap or rim. */
export function balanceCrownLight(material, mask = float(1)) {
  if (!material.foliageThicknessNode) return;
  material.foliageWrapDiffuseNode = material.foliageWrapDiffuseNode.mul(controls.wrap).mul(mask);
  material.foliageRimGlowNode = material.foliageRimGlowNode.mul(controls.rim).mul(mask);
  material.foliageTransmissionNode = material.foliageTransmissionNode.mul(controls.transmission);
}

/** Graze exposed leaf masses with horizon light at eye level and sky light overhead. */
export function crownSkyWeight(visibility, snow, mask, elevation) {
  const grazing = normalView.dot(positionViewDirection).abs().clamp(0, 1).oneMinus();
  const exposed = smoothstep(0.65, 1, visibility).mul(smoothstep(-0.45, 0.65, normalWorld.y));
  return controls.skyScatter.mul(exposed).mul(grazing.mul(grazing))
    .mul(smoothstep(-0.2, 0.2, elevation)).mul(snow.oneMinus()).mul(mask);
}

export function crownSkyGain() {
  return normalWorld.y.mul(controls.skyGradient).add(1);
}

/** Filter the existing vertex noise into broad, tree-local clusters that fade before the atlas handoff. */
export function crownClusterTint(seed) {
  const local = positionGeometry.xz.add(positionGeometry.y.mul(vec2(0.43, -0.61)));
  const uv = local.mul(0.045).add(seed.mul(vec2(17.3, 5.1)));
  const field = texture(acquireWorldNoise().texture, uv).depth(int(WORLD_NOISE_LAYERS.macro)).level(3).b;
  const group = smoothstep(0.30, 0.70, field).mul(2).sub(1);
  const near = smoothstep(18, 50, positionView.length()).oneMinus();
  const amount = varying(group.mul(near).mul(controls.clusterContrast), 'crownClump');
  const tint = vec3(1).add(vec3(1, 0.76, 0.25).mul(amount));
  if (!closeControl('tone')) return tint;
  const luma = tint.dot(vec3(0.2126, 0.7152, 0.0722));
  return tint.mul(luma.clamp(0.94, 1.06).div(luma.max(1e-4)));
}

/** Fold opposite card normals toward the crown, with a continuous fallback where views cancel. */
export function crownAtlasNormal(normal, coords, mask, conifer, overhead, crownShare = null) {
  const x = coords.x.mul(2).sub(1);
  const vertical = coords.y.mul(2).sub(1);
  const y = conifer ? mix(float(0.42), vertical, overhead) : vertical.sub(overhead.oneMinus().mul(0.2));
  const outward = vec3(x, y, 0.62);
  const alignment = normal.dot(outward).mul(3).clamp(-1, 1);
  const folded = normal.mul(alignment);
  const soft = crownShare
    ? mix(folded, outward.normalize(), crownShare.max(alignment.abs().oneMinus()))
    : mix(folded, outward, controls.atlasSoftness.max(alignment.abs().oneMinus()));
  return mix(normal, soft, mask);
}
