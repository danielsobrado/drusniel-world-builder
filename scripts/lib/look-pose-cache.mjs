import { readFile, writeFile } from 'node:fs/promises';

/**
 * Poses the look harness resolves by searching (a spot inside a biome, a closed canopy
 * near an anchor), kept between runs so a round goes straight to its shots: the Stonehold
 * biome search alone took ~6.5 min on Astalor (2026-12-19). A saved pose is only a hint —
 * the page re-checks it cheaply before use, and a pose that no longer holds is searched
 * again and replaced. Commit the file after a run that adds to it.
 */
export const LOOK_POSE_CACHE_VERSION = 1;

export const biomePoseKey = (world, tileId) => `biome:${world}:${tileId}`;
export const canopyPoseKey = (world, { tileId, x, z, coverage = 0.75 }) => `canopy:${world}:${tileId}:${x}:${z}:${coverage}`;

export async function openLookPoseCache(file, { enabled = true } = {}) {
  let entries = {};
  if (enabled) {
    try {
      const stored = JSON.parse(await readFile(file, 'utf8'));
      if (stored?.schemaVersion === LOOK_POSE_CACHE_VERSION && stored.poses && typeof stored.poses === 'object') entries = stored.poses;
    } catch { /* no cache yet */ }
  }
  let dirty = false;
  const stats = { hits: 0, misses: 0, stale: 0 };
  return {
    stats,
    get(key) { return enabled ? entries[key] ?? null : null; },
    set(key, pose) { entries[key] = { ...pose }; dirty = true; },
    forget(key) { if (key in entries) { delete entries[key]; dirty = true; } },
    async save() {
      if (!enabled || !dirty) return false;
      const poses = Object.fromEntries(Object.keys(entries).sort().map(key => [key, entries[key]]));
      await writeFile(file, `${JSON.stringify({ schemaVersion: LOOK_POSE_CACHE_VERSION, poses }, null, 2)}\n`);
      dirty = false;
      return true;
    },
  };
}
