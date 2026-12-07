/** On-demand diagnostics, including resumable jobs between queue synchronizations. */
export function sceneryPreparationStatus(surface) {
  const names = ['grass','flower','tree','rock','bush','detail'];
  const queues = Object.fromEntries(names.map(name => [name, surface[`${name}BuildQueue`]?.getDiagnostics() ?? emptyQueue()]));
  for (const name of ['tree','rock']) queues[`${name}Manifest`] = surface[`${name}View`]?.manifestStore?.queue.getDiagnostics() ?? emptyQueue();
  const staged = [surface.rockView,surface.treeView,surface.bushView,...(surface.detailViews ?? [])]
    .filter(view => view?.stagedRebuild || view?.pendingRebuild || view?.pendingLodRebuild);
  const queueDepth = Object.values(queues).reduce((sum,q) => sum+q.depth,0);
  const fields = surface.preparedPlacement?.pending?.size ?? 0;
  const meadow = surface.meadowGrass?.getState().building ?? 0;
  const draws = surface.terrainView.drawPreparation?.requiredPending ?? 0;
  const variants = surface.preparationVariants?.() ?? 0;
  const waterObstacles = surface.waterObstacleUpdates?.pending ?? 0;
  const errors = [surface.preparedPlacement?.error,surface.rockView?.assetError].filter(Boolean).map(error => String(error.message ?? error));
  errors.push(...(surface.variantResidency?.getPreparationStatus().errors ?? []));
  const settlements = surface.terrainView.settlementView?.getPreparationStatus?.() ?? { ready: true };
  const towns = surface.terrainView.townRuntime?.getPreparationStatus?.() ?? { ready: true };
  const objects = surface.terrainView.objectView?.pendingObjectUpdates?.size ?? 0;
  const farTerrain = surface.terrainView.macroFarTerrain?.getPreparationStatus?.() ?? { ready: true };
  const ambience = surface.terrainView.worldAmbience;
  const ambientGround = Boolean(ambience?.system.ground?.job || ambience?.preparing);
  const valleyGround = Boolean(surface.terrainView.valleyFog?.patch?.job);
  const minimap = Boolean(surface.terrainView.minimapPreparation?.minimapRequest);
  const geology = [surface.alpineRockView, surface.glacierSeracView, surface.icebergView]
    .reduce((sum, view) => sum + (view?.residency?.pending?.length ?? 0) + Number(Boolean(view?.publicationPending)), 0);
  const oldestRequiredJobAgeMs = Math.max(0, ...Object.values(queues).map(queue => queue.oldestAgeMs ?? 0));
  const supersededJobs = Object.values(queues).reduce((sum, queue) => sum + (queue.cancelled ?? 0), 0);
  const blockers = Object.entries({ ...Object.fromEntries(Object.entries(queues).map(([name, queue]) => [name, queue.depth])),
    fields, meadow, draws, variants, waterObstacles, geology, staged: staged.length, errors: errors.length,
    settlements: !settlements.ready, towns: !towns.ready, objects, farTerrain: !farTerrain.ready,
    ambientGround, valleyGround, minimap }).filter(([, pending]) => pending).map(([name]) => name);
  return { blockers, activeGeneration: surface.terrainView.preparationGeneration ?? 0, oldestRequiredJobAgeMs, supersededJobs, ready: queueDepth+fields+meadow+draws+variants+staged.length+waterObstacles+geology === 0 && errors.length === 0
      && settlements.ready && towns.ready && objects === 0 && farTerrain.ready && !ambientGround && !valleyGround && !minimap,
    settlements, towns, objects, farTerrain, ambientGround, valleyGround, minimap,
    queueDepth, fields, meadow, draws, variants, waterObstacles, geology, staged: staged.length, queues, errors,
    blockedJobs: staged.filter(view => view.blockedDependency).map(view => ({
      key: (view.pendingRebuild ?? view.pendingLodRebuild ?? view.stagedRebuild?.job)?.key,
      focus: view.stagedRebuild?.job.focus, revision: view.stagedRebuild?.revision, generation: view.stagedRebuild?.generation,
      lastProgressAt: view.stagedRebuild?.lastProgressAt, ...view.blockedDependency,
    })) };
}
const emptyQueue = () => ({depth:0,oldestAgeMs:0,completed:0,advanced:0,blocked:0,cancelled:0});
