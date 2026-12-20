// Resolves the visual realism profile once the renderer has chosen its device.
// The existing quality tier is the water tier (`stylizedSurface.water.qualityTier`), the
// only engine-wide high/ultra setting; on WebGL it is already forced low.
import { describeVisualCapabilities, resolveVisualProfile } from './resolveVisualProfile.js';

/** @returns {object|null} frozen profile, or null when the config carries no realism block */
export function resolveTerrainVisualProfile(stylizedConfig, rendererCapabilities) {
  const realism = stylizedConfig?.visualRealism;
  if (!realism?.source) return null;
  const capabilities = describeVisualCapabilities(rendererCapabilities, {
    quality: stylizedConfig.water?.qualityTier ?? null,
    qaProfile: realism.overrides?.qaProfile ?? null,
  });
  return resolveVisualProfile(realism.source, capabilities, realism.overrides);
}
