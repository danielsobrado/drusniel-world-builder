import * as THREE from 'three/webgpu';

import { stormLadder } from './SkyLook.js';

/**
 * Storm air laid over the finished look (after the regional fog bound, snow
 * country and the bog murk): it is weather, not region (plan §4.1–4.2).
 *
 * Fog closes to a visibility target per storm level, converted against the
 * active base density, so it only ever thickens a look. Rain pulls the fog
 * toward a dark blue-grey, snow toward a sky-lit white, and a heavy snowstorm
 * becomes a whiteout: the fog band rises to the zenith and the sun and stars go.
 */

/**
 * Metres seen at 5 % contrast per level (clear, light, moderate, heavy, storm), near
 * real rain (light > 4 km, a downpour a few hundred metres). A 150 m storm left ~57 %
 * fog at 80 m and greyed a woodland view flat; 400 m keeps ~11 % there, so the near
 * trees read and only the far valley goes. 600 m (2026-12-03): at 400 a town street
 * half-vanished by 150 m and read as a fog wall (town-rain-12); the rain itself carries
 * the weather, the air only takes the distance.
 */
const RAIN_VISIBILITY = Object.freeze([Infinity, 5000, 2000, 1000, 600]);
/**
 * A blizzard keeps its near field: footing, rocks and the next ridge read and only
 * the distance goes; the flakes and their curtain carry the density. 520
 * (2026-12-25): at 160 the sky's aerial haze, which thickens with the same scale,
 * took the middle ground as well and the whole view went blank.
 */
const SNOW_STORM_VISIBILITY = 520;
/** How much thicker the storm's air is at the height of a squall. */
const SQUALL_FOG = 0.7;
/** FogExp2: visibility at 5 % contrast ≈ 1.73 / density. */
const CONTRAST_DISTANCE = 1.73;
const RAIN_FOG = '#4a535c';
/** A shade under lit snow, and cooler: in the snow's own white the ground had nothing to stand against. */
const SNOW_FOG = '#a7b4c2';
/**
 * Exposure a daylight rainstorm opens to, as a share of the look's: the eye (and a
 * camera) opens up under a dark deck as it stops down for snow (`snowCountryLook`).
 * The 150 m fog used to stand in for this by greying the wood; without it a storm
 * floor under canopy read black. The sky follows only a quarter of it.
 */
// Rain leaves ~15 % of clear-noon light (sun ×0.1, sky fill ×1.1). At 1.8 the frame
// fell to a third of its dry value; at 2.6 rain read as bright as a dry day and broke
// the qa:look rule that rain stays at most 0.8 of dry (wetland-rain-12, 1.07). 2.1
// (2026-12-03): at 1.9 storm ground read near black under a bright deck (coast-storm-12,
// wetland rain at 0.66 of dry); the gate now holds rain between 0.6 and 0.8 of dry.
const RAIN_EXPOSURE = 2.1;
/** A night storm opens this share as far as a daylight one: dark, but not crushed to one level. */
const NIGHT_RAIN_OPENING = 0.4;
/** Night scale of the storm fog colours, linear (≈ ×0.35 in sRGB): a storm at night stays dark. */
const NIGHT_FOG = 0.1;

/** How much brighter than the look's own far air a storm's may be. */
const AIR_OVER_SKY = 1.25;

const luminance = ({ r, g, b }) => Math.max(1e-4, 0.2126 * r + 0.7152 * g + 0.0722 * b);
const clamp01 = (value) => Math.max(0, Math.min(1, value));
const mixed = (a, b, t) => a + (b - a) * t;
const smoothstep = (edge0, edge1, x) => {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};
const fogA = new THREE.Color();
const fogB = new THREE.Color();

/** The fog density a storm asks for (FogExp2 units), 0 at clear. */
export function stormFogDensity(storm, snowShare = 0) {
  const visibility = RAIN_VISIBILITY.map((metres, i) => (i === RAIN_VISIBILITY.length - 1
    ? metres + (SNOW_STORM_VISIBILITY - metres) * clamp01(snowShare)
    : metres));
  return stormLadder(visibility.map((metres) => CONTRAST_DISTANCE / metres), storm);
}

/** How white the sky is (0..1): only heavy snow brings a whiteout. */
export function stormWhiteout(storm, snowShare = 0) {
  return clamp01(snowShare) * smoothstep(0.6, 1, storm);
}

/**
 * @param {object} look a finished sky look
 * @param {{ storm: number, snowShare: number }} weather StormState frame values
 * @param {number} baseFogDensity the scene fog density a `fogDensityScale` of 1 means
 */
export function stormAirLook(look, { storm = 0, snowShare = 0, squall = 0 } = {}, baseFogDensity = 0) {
  const s = clamp01(storm);
  if (s === 0) return look;
  const share = clamp01(snowShare);
  const result = { ...look };
  if (baseFogDensity > 0) {
    // A squall closes the air in (StormState.squall): visibility pulses with the gusts.
    const density = stormFogDensity(s, share) * (1 + SQUALL_FOG * clamp01(squall));
    result.fogDensityScale = Math.max(look.fogDensityScale, density / baseFogDensity);
  }
  const nightness = clamp01(look.nightness ?? (look.night ? 1 : 0));
  const night = 1 - (1 - NIGHT_FOG) * nightness;
  fogB.set(RAIN_FOG).lerp(fogA.set(SNOW_FOG), share).multiplyScalar(night);
  // Flakes are lit by the sky behind them: at dusk, air paler than its sky cut every far house out in grey.
  fogB.multiplyScalar(Math.min(1, luminance(fogA.set(look.fogColor)) * AIR_OVER_SKY / luminance(fogB)));
  result.fogColor = `#${fogA.set(look.fogColor).lerp(fogB, 0.85 * smoothstep(0.2, 1, s)).getHexString()}`;
  // The dome sinks into the murk with the far trees, or the horizon draws a seam.
  const whiteout = stormWhiteout(s, share);
  // Rain keeps its cloud deck in view (0.45); snow sinks the dome into the air, and sooner.
  result.skyFog = Math.max(look.skyFog ?? 0, mixed(0.45 * smoothstep(0.4, 1, s), 0.7 * smoothstep(0.1, 0.7, s), share), whiteout);
  result.whiteout = Math.max(look.whiteout ?? 0, whiteout);
  // Snow light comes from everywhere: the white air lifts the ambient the cloud took.
  result.ambientIntensity = look.ambientIntensity * (1 + 0.1 * share * s);
  // Rain only: snow air is already bright. A night storm opens less and stays darker than day.
  const open = (RAIN_EXPOSURE - 1) * smoothstep(0.2, 1, s) * (1 - share) * (1 - (1 - NIGHT_RAIN_OPENING) * nightness);
  result.exposure = (look.exposure ?? 1) * (1 + open);
  // A room has its own light to open to (StylizedSkyView.applyExposure).
  result.stormOpening = 1 + open;
  return result;
}
