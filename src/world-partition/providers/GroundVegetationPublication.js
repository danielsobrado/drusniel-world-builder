import { publishedTerrainDescriptor } from '../../editor/stylized/PublishedTerrainSlot.js';
import { drawSubmissionEvidence } from './DrawSubmissionEvidence.js';

export function slotVegetationPublication(slots, cell, settings, terrainView, kind) {
  if (settings?.enabled === false) return { published: true, reason: 'layer-disabled' };
  const slot = slots?.find(slot => publishedTerrainDescriptor(slot.terrainSlot)?.key === cell.key);
  if (!slot) return { published: null, reason: 'slot-not-resident' };
  const focus = terrainView?.focusChunk;
  if (focus && Math.max(Math.abs(cell.cx - focus.chunkX), Math.abs(cell.cz - focus.chunkZ)) > settings.residentRadius) {
    return { published: null, reason: 'outside-layer-radius' };
  }
  if (kind === 'grass' && slot.hasEligibleGrass === false && slot.eligibilityPage === slot.terrainSlot.page
      && slot.eligibilityRevision === slot.terrainSlot.pageRevision) {
    return { published: true, current: true, instances: 0, reason: 'ineligible-grass' };
  }
  if (slot.readyKey !== cell.key || slot.readyRevision !== slot.terrainSlot.pageRevision || slot.readyPage !== slot.terrainSlot.page
      || slot.pendingRebuild || slot.buildState || !slot.geometry) {
    return { published: false, reason: 'slot-build-pending' };
  }
  const instances = slot.geometry.instanceCount;
  if (instances > 0 && !slot.mesh.visible) return { published: false, reason: 'slot-draw-hidden' };
  return { published: true, current: true, instances, reason: 'slot-committed',
    ...(instances > 0 ? drawSubmissionEvidence(terrainView, [slot.mesh]) : {}) };
}

export function meadowCellPublication(layer, cell, terrainView) {
  if (!layer || !cell.bounds || !(layer.tileSize > 0)) return { published: null, reason: 'meadow-unavailable' };
  const { minX, maxX, minZ, maxZ } = cell.bounds;
  const size = layer.tileSize;
  let requested = 0, published = 0, current = 0, empty = 0;
  const meshes = new Set();
  for (let z = Math.floor(minZ / size); z < Math.ceil(maxZ / size); z++) {
    for (let x = Math.floor(minX / size); x < Math.ceil(maxX / size); x++) {
      const tile = layer.tiles.get(`${x}:${z}`);
      if (!tile || tile.band === null) continue;
      requested++;
      if (!tile.output) continue;
      const isEmpty = tile.output.count === 0;
      const batch = layer.batches.batches.get(tile.builtBand);
      const mesh = batch?.slots.get(tile)?.mesh;
      if (!isEmpty && (!layer.batches.isPublished(tile) || !mesh?.visible)) continue;
      published++;
      if (isEmpty) empty++;
      else meshes.add(mesh);
      if (tile.revision !== null && tile.builtRevision === tile.revision && tile.band === tile.builtBand) current++;
    }
  }
  return { published: requested ? published === requested : null, current: requested ? current === requested : null,
    requested, publishedTiles: published, currentTiles: current, emptyTiles: empty,
    reason: requested ? 'meadow-known-tiles' : 'no-requested-meadow-tiles',
    ...drawSubmissionEvidence(terrainView, [...meshes]) };
}
