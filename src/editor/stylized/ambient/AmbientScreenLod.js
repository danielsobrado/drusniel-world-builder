const DEFAULT_THRESHOLDS = Object.freeze({ fadeStartPixels: 0.15, fadeEndPixels: 0.75 });
const MIN_CLIP_W = 1e-6;

export function resolveAmbientScreenLod(source = {}) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new TypeError('ambientEffects.screenLod must be an object');
  }
  const { fadeStartPixels = DEFAULT_THRESHOLDS.fadeStartPixels, fadeEndPixels = DEFAULT_THRESHOLDS.fadeEndPixels } = source;
  if (!Number.isFinite(fadeStartPixels) || !Number.isFinite(fadeEndPixels)
    || fadeStartPixels < 0 || fadeEndPixels <= fadeStartPixels || fadeEndPixels > 1) {
    throw new RangeError('ambientEffects.screenLod requires 0 <= fadeStartPixels < fadeEndPixels <= 1');
  }
  return { fadeStartPixels, fadeEndPixels };
}

/** Only explicitly authored, non-emissive round motes are eligible. */
export function selectAmbientScreenLod(settings, policy) {
  return policy && settings.screenLod === true && settings.shape === 'soft'
    && settings.blending === 'normal' && settings.lighting === 'sun'
    && !settings.swarm && !settings.burst && !settings.waterDepth && !settings.hop ? policy : null;
}

/** Node arithmetic shared with the scalar reference tests. Clip W handles both camera projections. */
export function screenLodWeight({ size, clipW, projectionX, projectionY, viewportWidth, viewportHeight }, policy) {
  const pixels = projectionX.abs().mul(viewportWidth).max(projectionY.abs().mul(viewportHeight))
    .mul(size).mul(0.5).div(clipW.max(MIN_CLIP_W));
  const valid = clipW.greaterThan(MIN_CLIP_W).and(viewportWidth.greaterThan(0)).and(viewportHeight.greaterThan(0));
  return valid.select(pixels.smoothstep(policy.fadeStartPixels, policy.fadeEndPixels), 1);
}
