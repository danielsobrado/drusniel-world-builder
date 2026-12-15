import { Color, MathUtils } from 'three/webgpu';

const incident = new Color();
const key = new Color();
const luma = colour => colour.r * 0.2126 + colour.g * 0.7152 + colour.b * 0.0722;

/** Tint the lower hemisphere by the light falling on horizontal ground, retaining the biome's luminance. */
export function groundBounceColor(look, sky, share, target) {
  target.set(look.groundLightColor);
  if (!share) return target;
  const projected = Math.max(0, Math.sin(MathUtils.degToRad(look.sunElevation)));
  incident.copy(sky).multiplyScalar(look.ambientIntensity)
    .add(key.set(look.directionalColor).multiplyScalar(projected * look.directionalIntensity));
  const level = luma(incident);
  if (level > 1e-6) target.lerp(incident.multiplyScalar(luma(target) / level), share);
  return target;
}

/** The part of the key still capable of casting a distinct shadow. */
export function clearSkyShare(look) {
  return 1 - Math.max(look?.overcastAmount ?? 0, look?.whiteout ?? 0, look?.stormAmount ?? 0);
}
