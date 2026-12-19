import * as THREE from 'three';

/**
 * V01's leaf colour per terrain ID: a local biome estimate of canopy reflectance, never a
 * tree readback. Resolution order per ID: `vegetationRamp.body`, then `biomeLooks.canopy`;
 * anything else is neutral grey (no tint). Authored sRGB is decoded to linear once
 * (`THREE.Color` with colour management). Built when configuration changes, never per tick.
 * An optional `season(colour, tileId)` applies the resolved vegetation season before use.
 */
export const CANOPY_FILL_PALETTE_SIZE = 256;
const NEUTRAL = 0.5;

export function canopyBody(biomeLooks, id) {
  return biomeLooks?.vegetationRamp?.[id]?.body ?? biomeLooks?.canopy?.[id];
}

/**
 * @param {{vegetationRamp?: Record<number, {body: string}>, canopy?: Record<number, string>} | null} biomeLooks
 * @param {{season?: (rgb: number[], tileId: number) => number[]}} [options]
 * @returns {{linear: Float32Array, bytes: Uint8Array, revision: string, sources: string[]}}
 */
export function buildCanopyFillPalette(biomeLooks, { season = null } = {}) {
  const linear = new Float32Array(CANOPY_FILL_PALETTE_SIZE * 3).fill(NEUTRAL);
  const sources = new Array(CANOPY_FILL_PALETTE_SIZE).fill('neutral');
  const colour = new THREE.Color();
  for (let id = 0; id < CANOPY_FILL_PALETTE_SIZE; id++) {
    const authored = canopyBody(biomeLooks, id);
    if (authored === undefined) continue;
    colour.set(authored);
    let rgb = [colour.r, colour.g, colour.b];
    if (season) rgb = season(rgb, id);
    if (!rgb.every(value => Number.isFinite(value) && value >= 0)) throw new Error(`Canopy fill palette: invalid colour for terrain ${id}.`);
    linear.set(rgb.map(value => Math.min(1, value)), id * 3);
    sources[id] = biomeLooks.vegetationRamp?.[id]?.body !== undefined ? 'vegetationRamp.body' : 'canopy';
  }
  const bytes = Uint8Array.from(linear, value => Math.round(value * 255));
  let hash = 2166136261;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619) >>> 0;
  return Object.freeze({ linear, bytes, revision: hash.toString(16).padStart(8, '0'), sources: Object.freeze(sources) });
}
