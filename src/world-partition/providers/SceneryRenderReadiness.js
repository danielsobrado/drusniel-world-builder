function unverifiedWindow(reason, status, blockers) {
  return { ready: null, scope: 'window', reason, windowReady: status?.ready ?? null,
    blockers, errors: status?.errors ?? [] };
}

/** Regional batch status cannot certify the publication of an individual cell. */
export function vegetationRenderReadiness(surface, diagnostic = false) {
  if (!surface) return { ready: null, reason: 'vegetation-view-unverified' };
  if (surface.enabled === false) return { ready: true, reason: 'vegetation-disabled' };
  if (!diagnostic) return null;
  const status = surface.getPreparationStatus?.();
  const blockers = (status?.blockers ?? []).filter(name => !['settlements', 'towns', 'objects',
    'farTerrain', 'minimap', 'ambientGround', 'valleyGround', 'waterObstacles'].includes(name));
  if (status?.pendingProceduralPrototypes > 0) blockers.push('prototypes');
  return unverifiedWindow('vegetation-cell-publication-unverified', status ? {
    ready: blockers.length === 0 && !(status.errors?.length), errors: status.errors,
  } : null, blockers);
}

export function settlementRenderReadiness(view, diagnostic = false) {
  if (!view) return { ready: null, reason: 'settlement-view-unverified' };
  const towns = view.terrainView?.townRuntime;
  if (view.enabled === false && !towns) return { ready: true, reason: 'settlements-disabled' };
  if (!diagnostic) return null;
  const status = view.getPreparationStatus?.();
  const townStatus = towns?.getPreparationStatus?.();
  const blockers = [];
  if (status?.ready === false) blockers.push('procedural-settlements');
  if (townStatus?.ready === false) blockers.push('kit-towns');
  const known = (view.enabled === false || typeof status?.ready === 'boolean')
    && (!towns || typeof townStatus?.ready === 'boolean');
  return unverifiedWindow('settlement-cell-publication-unverified', known ? {
    ready: blockers.length === 0, errors: [...(status?.errors ?? []), ...(townStatus?.errors ?? [])],
  } : null, blockers);
}
