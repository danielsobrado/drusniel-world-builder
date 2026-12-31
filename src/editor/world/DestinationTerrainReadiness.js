import { chunkKey, writeWorldToChunk } from './WorldCoordinates.js';

/** A camera cut must not wait for offscreen speculative GPU uploads. */
export function partitionDestinationKey(view, position = null, required = false) {
  if (!required && !view?.worldPartition?.config?.enabled) return null;
  const chunk = position
    ? writeWorldToChunk(position.x, position.z, view.worldStore.tileSize, view.worldStore.chunkSize, {})
    : view.focusChunk;
  return chunk ? chunkKey(chunk.chunkX, chunk.chunkZ) : null;
}

export function destinationTerrainPublished(view, key) {
  if (key === null) return true;
  return !view.disposed && Boolean(view.slots?.some(slot =>
    slot.key === key && slot.activeDescriptor?.key === key
    && slot.mesh?.visible && slot.page && !slot.loading));
}
