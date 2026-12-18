import * as THREE from 'three';
import { dot, float, max, mix, normalWorld, smoothstep, vec3 } from 'three/tsl';
import { resolveCanopyGrade } from './canopyGrade.js';
import { applyBiomePaletteResponse } from './biomePaletteResponse.js';

/** Brightest channel a petal keeps: hue survives, only its value is lifted. */
const PETAL_MIN_PEAK = .56;
const FALLBACK_PALETTE_TILE = Object.freeze({ 0: 3, 1: 10, 2: 10, 11: 10, 32: 10 });
const OPEN_DRY_BIOMES = new Set([0, 1, 2, 3, 10, 11, 32]);
const MEADOW_BIOMES = new Set([4, 14]);
/** Linear blue kept by the understory ramp, to sit in the rendered grass's hue (2026-11-24). */
const SWARD_BLUE = 0.68;
/** Linear share of a biome's canopy colour its shaded crown interior keeps. */
const BIOME_CANOPY_SHADE = 0.5;
/**
 * Sun-bleached dust and dry earth are each plant's own colour lifted toward pale,
 * as on the town's walls (townWeathering): the rocks' style, not their colour.
 * Pulled to the rocks' one limestone dust, every biome's understory came out alike.
 */
function bleached(color, lift = 0.42, hueKeep = 0.7) {
  const luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  return mix(vec3(luma), color, hueKeep).mul(1 - lift).add(lift * 0.62);
}

/** Understory bridges the meadow and canopy, using their configured pigments. */
export function resolveFoliagePalette(config = {}, tileId = null) {
  // The grass palette before frost was folded into it (applyBiomeLooks).
  const meadow = config.grass?.meadow?.palette?.unfrosted ?? config.grass?.meadow?.palette;
  const grass = meadow?.byTileId?.[tileId] ?? meadow?.byTileId?.[FALLBACK_PALETTE_TILE[tileId]] ?? meadow;
  const canopy = resolveCanopyGrade(config.trees?.canopyGrade);
  const base = new THREE.Color(grass?.base ?? config.color?.bottom ?? '#50852b');
  const tip = new THREE.Color(grass?.tip ?? config.color?.top ?? '#a6bf65');
  // Plants nod to their own biome's crowns (biome-looks `canopy`, the colour crowns are
  // tinted toward), so soil, grass, shrub and crown run as one ramp per biome; the one
  // world-wide canopy grade gave every wood's shrubs the same tips (2026-12-04).
  const biomeCanopy = tileId !== null ? config.biomeLooks?.canopy?.[tileId] : null;
  // A biome's own vegetation ramp (biome-looks `vegetationRamp`) names the stops outright.
  const ramp = tileId !== null ? config.biomeLooks?.vegetationRamp?.[tileId] : null;
  const shadowColor = ramp ? new THREE.Color(ramp.shadow) : biomeCanopy
    ? new THREE.Color(biomeCanopy).multiplyScalar(BIOME_CANOPY_SHADE)
    : new THREE.Color(canopy?.shadow ?? config.trees?.leafBottom ?? '#286746');
  const lightColor = new THREE.Color(ramp?.sun ?? biomeCanopy ?? canopy?.light ?? config.trees?.leafTop ?? '#8cb75a');
  // Open country keeps its own ground's pigment; only woods lean to the canopy's.
  // Each biome's own understory look (biome-looks `understory`) does the rest.
  if (tileId !== null && OPEN_DRY_BIOMES.has(tileId)) {
    base.lerp(shadowColor, 0.06);
    tip.lerp(lightColor, 0.12);
  // With one world-wide canopy grade a strong lean gave every wood's plants the
  // same tips (a wetland's read #91a956 over sedge tipped #6b7a3c), so it was cut to
  // 0.07/0.15. The lean now goes to the biome's own crowns, so woods take the
  // stronger lean back: shrubs sit between their grass and their canopy.
  } else if (tileId !== null && MEADOW_BIOMES.has(tileId)) {
    base.lerp(shadowColor, biomeCanopy ? 0.15 : 0.1);
    tip.lerp(lightColor, biomeCanopy ? 0.3 : 0.2);
  } else {
    base.lerp(shadowColor, biomeCanopy ? 0.18 : 0.07);
    tip.lerp(lightColor, biomeCanopy ? 0.36 : 0.15);
  }
  // V07 (off: no change): green stops lean toward the biome's body, luminance kept,
  // saturation change limited, faded by snow; authored ramps keep their stops.
  applyBiomePaletteResponse({ base, tip }, {
    shadow: shadowColor, light: lightColor, canopy: biomeCanopy ? new THREE.Color(biomeCanopy) : null,
    authoredRamp: Boolean(ramp), graded: tileId !== null && canopy !== null,
    snow: tileId !== null ? (config.biomeLooks?.snow?.ground?.[tileId] ?? 0) : 0,
  });
  // The grass renders warmer than its configured pigment (ground style, stand tones,
  // warm transmission): measured at noon, plants read blue/green 0.6 to the sward's
  // 0.45 with red/green matched. Pull only blue, so the layers share one hue family.
  base.b *= SWARD_BLUE;
  tip.b *= SWARD_BLUE;
  return { base, tip, exposure: config.understory?.paletteExposure ?? 1.7 };
}

export function fallingLeafPalette(config = {}, tileId = null) {
  const { base, tip } = resolveFoliagePalette(config, tileId);
  // Fresh, mature and pale green leaves from one stand; no unrelated white/gold.
  return [base.clone().lerp(tip, 0.35), base.clone().lerp(tip, 0.75), tip];
}

function understoryRamp(sample, palette) {
  const luminance = dot(sample, vec3(0.2126, 0.7152, 0.0722));
  // Keep per-card texture contrast soft (0.16..0.72) so puff normals and wrapped
  // lighting model shrubs and ferns as lush, grounded tufts without chalky highlights.
  const t = smoothstep(0.025, 0.8, luminance.mul(palette.exposure)).mul(0.56).add(0.16);
  return mix(vec3(...palette.base.toArray()), vec3(...palette.tip.toArray()), t);
}

/** Sun-facing dust only. The shared terrain contact pass seats the plant's foot. */
function applyUnderstoryWeathering(color) {
  return mix(color, bleached(color), smoothstep(0.15, 0.88, normalWorld.y).mul(0.04));
}

/**
 * Per-pixel green-leaf detector shared between grading and meadow patch tinting.
 * Measured against the pixel's own green (chromaticity), not as an absolute
 * difference: the shrub atlases paint muted sage and olive leaves, and the old
 * `g − max(r, b) > 0.06` caught 5–45 % of their leaves, so most shrubs kept their
 * authored colour and each species wore a different, off-biome green (2026-12-02).
 * Leaves may lean yellow (red up to 0.9 of green); green must clearly beat blue, so
 * grey stone, bark, blossoms and berries stay protected.
 */
export function authoredGreenMask(sample) {
  const lead = sample.g.sub(max(sample.r.mul(0.9), sample.b.mul(1.25)));
  return smoothstep(0.02, 0.15, lead.div(max(sample.g, 0.001)));
}

/** Keep painted veins, stems and blossoms while harmonising them with the biome palette. */
export function gradeUnderstory(sample, palette, green = authoredGreenMask(sample)) {
  const luminance = dot(sample, vec3(0.2126, 0.7152, 0.0722));
  const earth = bleached(vec3(...palette.base.toArray()), 0.28, 0.72).mul(vec3(1.16, 1.0, 0.86));
  const mutedAccent = mix(
    mix(vec3(luminance), sample, 0.80),
    earth.mul(luminance.mul(1.15).add(0.42)),
    0.34,
  );
  const graded = mix(mutedAccent, understoryRamp(sample, palette), green.mul(0.92));
  return applyUnderstoryWeathering(graded);
}

/** Explicit parts protect yellow petals from the foliage green-pixel mask. */
export function gradePlantPart(sample, palette, role = 'auto') {
  if (role === 'auto' || role === 'leaf') return gradeUnderstory(sample, palette);
  // A whole plant painted off-green (teal roots) has no pixels worth protecting.
  if (role === 'foliage') return applyUnderstoryWeathering(mix(sample, understoryRamp(sample, palette), .9));
  if (role === 'stem') return applyUnderstoryWeathering(mix(sample, vec3(...palette.base.toArray()), .68));
  if (role === 'petal' || role === 'center') {
    const luminance = dot(sample, vec3(.2126, .7152, .0722));
    // Petals were painted for unlit rendering; lit, a deep violet reads as black.
    // A little desaturated, so blossoms never read as neon confetti; each keeps its own hue.
    const peak = max(max(sample.r, sample.g), max(sample.b, .001));
    return mix(vec3(luminance), sample, .68).mul(max(float(PETAL_MIN_PEAK).div(peak), 1)).mul(.88);
  }
  throw new Error(`Unknown plant material role: ${role}`);
}
