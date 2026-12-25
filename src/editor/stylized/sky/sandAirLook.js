import * as THREE from 'three/webgpu';

/**
 * A sandstorm's air laid over the finished look, as `stormAirLook` lays rain and
 * snow: the dust closes the distance, colours the haze, sinks the sky into it and
 * leaves the sun a pale disc. The drifting puffs near the camera are
 * `SandstormWeatherSystem`'s; without this the land behind them stayed clear.
 */

/** Metres seen at 5 % contrast in a full sandstorm: the near dunes read, the skyline goes. */
export const SAND_STORM_VISIBILITY = 260;
/** FogExp2: visibility at 5 % contrast ≈ 1.73 / density. */
const CONTRAST_DISTANCE = 1.73;
/** How much thicker the dust is at the height of a squall. */
const SQUALL_DUST = 0.5;
const SAND_FOG = '#c2a075';
/** Share of the look's sun and sky light left under a full storm. */
const SUN_LEFT = 0.45;
const SUN_GLOW_LEFT = 0.5;
/** How far the dome sinks into the dust: its lid still shows, so the sky is not one flat colour. */
const SKY_SUNK = 0.88;
/** Night scale of the dust's colour, linear, as the storm fog's. */
const NIGHT_DUST = 0.1;

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const ease = (value) => value * value * (3 - 2 * value);
const from = new THREE.Color();
const to = new THREE.Color();
const mixed = (hex, share, night) => `#${from.set(hex).lerp(to.set(SAND_FOG).multiplyScalar(night), share).getHexString()}`;

/** The fog density a sandstorm asks for (FogExp2 units), 0 when none blows. */
export function sandFogDensity(sand) {
  return ease(clamp01(sand)) * CONTRAST_DISTANCE / SAND_STORM_VISIBILITY;
}

/**
 * @param {object} look a finished sky look
 * @param {{ sand: number, squall: number }} weather StormState frame values
 * @param {number} baseFogDensity the scene fog density a `fogDensityScale` of 1 means
 */
export function sandAirLook(look, { sand = 0, squall = 0 } = {}, baseFogDensity = 0) {
  const s = ease(clamp01(sand));
  if (s === 0) return look;
  const result = { ...look };
  if (baseFogDensity > 0) {
    const density = sandFogDensity(sand) * (1 + SQUALL_DUST * clamp01(squall));
    result.fogDensityScale = Math.max(look.fogDensityScale, density / baseFogDensity);
  }
  const night = 1 - (1 - NIGHT_DUST) * clamp01(look.nightness ?? (look.night ? 1 : 0));
  result.fogColor = mixed(look.fogColor, 0.92 * s, night);
  result.directionalColor = mixed(look.directionalColor, 0.35 * s, 1);
  result.directionalIntensity = look.directionalIntensity * (1 - (1 - SUN_LEFT) * s);
  result.sunGlowIntensity = look.sunGlowIntensity * (1 - (1 - SUN_GLOW_LEFT) * s);
  result.skyFog = Math.max(look.skyFog ?? 0, SKY_SUNK * s);
  return result;
}
