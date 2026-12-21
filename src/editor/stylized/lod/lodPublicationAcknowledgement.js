import { chunkKey } from './chunkLodSignature.js';
import { acknowledgeContinuousLodPublication } from './continuousLodTransition.js';

/**
 * A layer's publication committed with `entries`: start the fade of every pair it carried
 * (LOD Phase 1D). Only the pair each entry names is acknowledged, so an older publication
 * that commits after a newer pair began leaves that pair waiting. Returns how many started.
 */
export function acknowledgeLodPublication(states, entries) {
  if (!(states instanceof Map) || !Array.isArray(entries)) return 0;
  let started = 0;
  for (const entry of entries) {
    if (entry.lodPair === undefined) continue;
    const key = chunkKey(entry.chunkX, entry.chunkZ);
    const state = states.get(key);
    const next = acknowledgeContinuousLodPublication(state, entry.lodPair);
    if (next === state) continue;
    states.set(key, next);
    started += 1;
  }
  return started;
}
