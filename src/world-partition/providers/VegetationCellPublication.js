import { drawSubmissionEvidence } from './DrawSubmissionEvidence.js';
import { meadowCellPublication, slotVegetationPublication } from './GroundVegetationPublication.js';

function currentStamp(view, stamp) {
  return stamp.generation === (view.terrainView?.preparationGeneration ?? 0)
    && stamp.revision === (view.revisionTracker?.revision ?? 0);
}

export function treeDrawEvidence(view, groups) {
  if (!groups) return null;
  const pools = {
    near: view.renderers, proxy: view.proxyRenderers, fallback: view.fallbackImpostorRenderers,
    cluster: view.clusterRenderers, understory: view.understoryRenderers,
  };
  const meshes = [];
  let missingGroups = 0;
  for (const [band, indices] of Object.entries(groups)) {
    for (const index of indices) {
      const parts = band === 'impostor' ? [view.impostorBatches?.[index]?.batch?.mesh] : pools[band]?.[index];
      const live = (parts ?? []).filter(Boolean);
      if (!live.length) missingGroups++;
      meshes.push(...live);
    }
  }
  return { ...drawSubmissionEvidence(view.terrainView, meshes), missingGroups };
}

export function treeCellPublication(view, cell, rockView) {
  if (!view || view.disposed) return { published: null, reason: 'tree-view-unavailable' };
  const snapshot = view.cellPublication;
  const entry = snapshot?.cells.get(cell.key);
  if (!entry) return { published: false, reason: 'tree-cell-not-published' };
  const current = currentStamp(view, snapshot) && entry.current
    && snapshot.prototypeRevision === (view.prototypeRevision ?? 0)
    && snapshot.paletteRevision === (view.biomeAssetPalette?.revision ?? 0)
    && snapshot.impostorVersion === view.impostorVersion
    && snapshot.rockPrototypeRevision === (rockView?.prototypeRevision ?? 0)
    && view.manifestStore?.peek(cell.cx, cell.cz) === entry.manifest
    && !view.manifestStore?.pendingKeys?.has(cell.key);
  return {
    published: true, current, placements: entry.manifest.length,
    bands: entry.representations.map(value => value.band),
    capacityUncertain: Boolean(snapshot.capacity.geometryDropped || snapshot.capacity.impostorDropped),
    sharedDrawEvidence: treeDrawEvidence(view, entry.drawGroups),
    reason: current ? 'tree-cell-committed' : 'tree-cell-retained-stale',
  };
}

export function scatterCellPublication(view, cell, rockView) {
  if (!view || view.disposed) return { published: null, reason: 'scatter-view-unavailable' };
  const snapshot = view.scatterPublication;
  if (!snapshot || snapshot.rows !== view.instanceRows || snapshot.chunks !== view.instanceRows?.chunks) {
    return { published: false, reason: 'scatter-cell-not-published' };
  }
  const entry = snapshot.chunks.get(cell.key);
  if (!entry) return { published: false, reason: 'scatter-cell-outside-publication' };
  const prototypeStamp = [
    view.prototypeRevision ?? 0, view.impostorVersion ?? 0,
    // Only bush jobs consume rockSource through the staged rebuild contract.
    rockView?.prototypeRevision ?? 0, view.biomeAssetPalette?.revision ?? 0,
  ].join(':');
  const current = currentStamp(view, snapshot) && snapshot.prototypes === prototypeStamp;
  const bands = entry.representations.map(value => value.band);
  const prototypes = new Set(entry.manifest.map(value => value.prototypeIndex));
  const meshes = [];
  for (const index of prototypes) for (const band of bands) {
    const parts = (band === 'near' ? view.meshes : view.proxyMeshes)?.[index] ?? [];
    meshes.push(...parts);
  }
  return { published: true, current, placements: entry.manifest.length, bands,
    sharedDrawEvidence: drawSubmissionEvidence(view.terrainView, meshes),
    reason: !current ? 'scatter-cell-retained-stale' : bands.length ? 'scatter-cell-committed' : 'scatter-cell-culled' };
}

/** Cell evidence is about committed instance records, not completed GPU execution. */
export function vegetationCellPublication(surface, cell) {
  const layers = {};
  if (surface.treeView && surface.config?.trees?.enabled !== false) layers.trees = treeCellPublication(surface.treeView, cell, surface.rockView);
  if (surface.rockView) layers.rocks = scatterCellPublication(surface.rockView, cell);
  if (surface.bushView) layers.bushes = scatterCellPublication(surface.bushView, cell, surface.rockView);
  for (const view of surface.detailViews ?? []) layers[view.layerName] = scatterCellPublication(view, cell);
  if (surface.meadowGrass) {
    layers.grassBlades = meadowCellPublication(surface.meadowGrass.blades, cell, surface.terrainView);
    if (surface.meadowGrass.cards) layers.grassCards = meadowCellPublication(surface.meadowGrass.cards, cell, surface.terrainView);
  } else if (surface.config?.grass) {
    layers.grass = slotVegetationPublication(surface.slots, cell, surface.config.grass, surface.terrainView, 'grass');
  }
  if (surface.config?.flowers) layers.flowers = slotVegetationPublication(
    surface.flowerView?.slots, cell, surface.config.flowers, surface.terrainView, 'flowers');
  return { scope: 'partial-cell', layers,
    // Renderer-owned wrappers, compute draws and geology are still unverified.
    ready: null };
}
