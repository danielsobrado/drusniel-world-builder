/** Evidence of renderer preparation and upload submission, not GPU execution completion. */
export function terrainRenderReadiness(view, cell, page = null) {
  if (!view) return null;
  if (view.disposed) return { ready: false, reason: 'terrain-disposed' };
  const slot = view.slots?.find(candidate => candidate.key === cell.key);
  if (!slot || slot.activeDescriptor?.key !== cell.key || !slot.mesh?.visible
      || slot.loading || !slot.page) return { ready: false, reason: 'terrain-not-published' };
  if (Number.isFinite(page?.revision) && slot.pageRevision < page.revision) {
    return { ready: false, reason: 'terrain-stale-page' };
  }
  const material = slot.mesh.material;
  const preparation = view.drawPreparation;
  if (!material || (slot.desiredMaterial && material !== slot.desiredMaterial)) {
    return { ready: false, reason: 'terrain-material-pending' };
  }
  if (!preparation?.settings?.enabled || preparation.disposed) {
    return { ready: null, reason: 'terrain-material-unverified' };
  }
  if (preparation.bypassedVariants?.get(slot.mesh)?.has(material)) {
    return { ready: null, reason: 'terrain-material-unverified' };
  }
  if (!preparation.isMaterialReady(slot.mesh, material)) {
    return { ready: false, reason: 'terrain-material-pending' };
  }
  // Same pinned Three renderer texture-version adapter used by StreamedTextureWarmup.
  const textures = view.renderer?._textures;
  if (typeof textures?.has !== 'function' || typeof textures?.get !== 'function') {
    return { ready: null, reason: 'terrain-upload-unverified' };
  }
  for (const texture of [slot.tileTexture, slot.surfaceMaskTexture, slot.heightTexture]) {
    if (!texture || !textures.has(texture) || textures.get(texture)?.version !== texture.version) {
      return { ready: false, reason: 'terrain-upload-pending' };
    }
  }
  return { ready: true, reason: 'terrain-renderer-prepared' };
}
