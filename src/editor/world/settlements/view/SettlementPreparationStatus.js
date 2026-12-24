/** On-demand readiness; compilation and reveal are part of publication. */
export function settlementPreparationStatus(view) {
  if (!view.enabled || view.disposed) return { ready: true, enabled: false };
  const pool = view.pool;
  let sites = 0, surfaces = 0, installation = 0, requestedBuildings = 0, requestedProps = 0;
  const skyline = view.skyline?.getPreparationStatus() ?? { ready: true, pending: 0 };
  const registry = view.registry?.pending ?? 0;
  const errors = [...(view.plans?.errors ?? []), ...(view.registry?.errors ?? []), ...(skyline.errors ?? [])];
  const plans = view.plans?.pending ?? 0;
  const rooms = view.terrainView?.interiorCells?.needed ?? 0;
  // Nobody has looked yet which towns are in reach: none being known says nothing.
  const survey = Number(view.surveyed === null);
  const selection = Number(Boolean(view.selectionJob));
  for (const site of view.sites.values()) {
    sites += Number(Boolean(site.job));
    surfaces += Number(!site.surfaces);
    installation += Number(!site.pavingReady);
    requestedBuildings += site.plan.buildings.length;
    requestedProps += site.plan.props?.length ?? 0;
    if (site.surfaceError) errors.push(String(site.surfaceError.message ?? site.surfaceError));
  }
  const houseLod = { accepted: 0, rejected: 0, nearTriangles: 0, farTriangles: 0, rejectionReasons: {} };
  for (const entry of pool.entries.values()) {
    if (entry.failed) errors.push(String(entry.failed.message ?? entry.failed));
    if (!entry.houseLod) continue;
    const lod = entry.houseLod;
    if (lod.accepted) {
      houseLod.accepted += 1;
      houseLod.nearTriangles += lod.nearTriangles;
      houseLod.farTriangles += lod.farTriangles;
    } else {
      houseLod.rejected += 1;
      houseLod.rejectionReasons[lod.reason] = (houseLod.rejectionReasons[lod.reason] ?? 0) + 1;
    }
  }
  const variants = pool.pending;
  const compilation = pool.uncompiled.length + pool.compiling + (pool.publications?.pending.size ?? 0);
  const reveal = pool.unrevealed.length;
  return { ready: survey + registry + plans + selection + sites + surfaces + installation + rooms + variants + compilation + reveal === 0 && skyline.ready
    && errors.length === 0 && (view.sites.size === 0 || (!view.dirty && !view.fading)),
  enabled: true, survey, registry, skyline, plans, selection, sites, surfaces, installation, rooms, variants, compilation, reveal,
  prototypeQueue: pool.getQueueStatus?.() ?? null,
  houseLod, districtProxyTargets: [...view.sites.values()].reduce((sum, site) => sum + (site.districtTargets?.size ?? 0), 0),
  requestedBuildings, requestedProps, visibleBuildings: view.visibleBuildings ?? 0,
  visibleProps: view.visibleProps ?? 0, residentSites: view.sites.size, errors: errors.slice(0, 16) };
}
