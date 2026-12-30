import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { surfacePreset } from 'procedural-texture-lab/surface';
import { SETTLEMENT_SURFACE_SETS } from '../../src/editor/world/settlements/surfaces/SettlementDressing.js';

export const SURFACE_FILES_DIRECTORY = 'public/assets/textures/settlement';
export const SURFACE_MANIFEST = `${SURFACE_FILES_DIRECTORY}/baked.json`;

/** How the pictures are written: the same as the photographed sets. A change here makes every file stale, as it should. */
export const SURFACE_ENCODING = Object.freeze({
  color: Object.freeze({ halved: false, webp: Object.freeze({ quality: 88 }) }),
  // Normals and packed data must not be smeared into their neighbours.
  normal: Object.freeze({ halved: false, webp: Object.freeze({ quality: 92, smartSubsample: false }) }),
  arm: Object.freeze({ halved: true, webp: Object.freeze({ quality: 92, smartSubsample: false }) }),
});
/** Raise it when the code that writes the pictures changes what it writes. */
const ENCODER_VERSION = 1;

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** The same text for the same data, whatever order its fields were written in. */
const canonical = (value) => JSON.stringify(value, (_, entry) => (
  entry && typeof entry === 'object' && !Array.isArray(entry) ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : 1))) : entry));

/** The commit of the Texture lab that is installed, from the lock file. */
export function lockedCommit(name, lock = JSON.parse(readFileSync(new URL('../../package-lock.json', import.meta.url), 'utf8'))) {
  const commit = lock.packages[`node_modules/${name}`]?.resolved?.split('#')[1];
  if (!/^[0-9a-f]{40}$/u.test(commit ?? '')) throw new Error(`package-lock.json names no commit for ${name}.`);
  return commit;
}

/** The sets that towns bake today, by name. */
export const bakedSets = () => Object.entries(SETTLEMENT_SURFACE_SETS).filter(([, set]) => set.surface);

/** The recipe of a set exactly as SettlementSurfaceBaker makes it. */
export function surfaceSetBakeRecipe(set) {
  const preset = surfacePreset(set.surface);
  return {
    ...preset,
    ...(set.shape ? { shape: { ...preset.shape, ...set.shape } } : {}),
    ...(set.weather ? { weather: { ...preset.weather, ...set.weather } } : {}),
  };
}

/** Names everything that decides the pictures of a set. */
export function surfaceSetKey(set, library = lockedCommit('procedural-texture-lab')) {
  return sha256(canonical({ recipe: surfaceSetBakeRecipe(set), size: set.size, encoder: { version: ENCODER_VERSION, maps: SURFACE_ENCODING }, library }));
}
