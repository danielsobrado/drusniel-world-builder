import { createIteratorBuilder } from './ResumableIterator.js';
import { acknowledgeLodPublication } from './lod/lodPublicationAcknowledgement.js';

/** Whether `view` still has a rebuild to commit, so a waiting LOD pair is late rather than lost. */
export function publicationPending(view, pendingProperty = 'pendingRebuild') {
  return Boolean(view[pendingProperty] || view.stagedRebuild);
}

/** Retain a complete publication while assembling its replacement in small units. */
export function stepViewRebuild(view, job, shouldYield, factory, pendingProperty = 'pendingRebuild') {
  if (!job) { cancelStagedViewRebuild(view); return false; }
  const focus = view.terrainView?.focusChunk;
  if (focus && job.focus && (focus.chunkX !== job.focus.chunkX || focus.chunkZ !== job.focus.chunkZ)) {
    cancelStagedViewRebuild(view);
    if (view[pendingProperty] === job) view[pendingProperty] = null;
    return false;
  }
  if (shouldYield?.()) return false;
  const revision = view.revisionTracker?.revision ?? 0;
  const generation = view.terrainView?.preparationGeneration ?? 0;
  const prototypes = `${view.prototypeRevision ?? 0}:${view.impostorVersion ?? 0}:${job.rockSource?.prototypeRevision ?? 0}:${view.biomeAssetPalette?.revision ?? 0}`;
  let state = view.stagedRebuild;
  const moved = state?.job.focus && job.focus
    && (state.job.focus.chunkX !== job.focus.chunkX || state.job.focus.chunkZ !== job.focus.chunkZ);
  if (!state || moved || state.generation !== generation || state.revision !== revision || state.prototypes !== prototypes) {
    cancelStagedViewRebuild(view);
    state = { job, revision, generation, prototypes, lastProgressAt: performance.now(), builder: createIteratorBuilder(() => factory(job)) };
    view.stagedRebuild = state;
  }
  view.currentShouldYield = shouldYield;
  const progress = state.builder.progress;
  const workBefore = view.workProgress ?? 0;
  view.blockedDependency = null;
  const result = state.builder.step({ shouldYield });
  view.workProgress = (view.workProgress ?? 0) + state.builder.progress - progress;
  if (view.workProgress > workBefore) state.lastProgressAt = performance.now();
  if (result === null) return false;
  view.stagedRebuild = null;
  view.lastUpdateKey = state.job.updateKey;
  // The commit boundary: pairs this publication carried start fading only now.
  acknowledgeLodPublication(view.chunkLodStates, (state.publishedPlan ?? state.job.plan)?.entries);
  if (view.instanceRows?.chunks) {
    view.scatterPublication = { rows: view.instanceRows, chunks: view.instanceRows.chunks,
      generation: state.generation, revision: state.revision, prototypes: state.prototypes };
  }
  const pending = view[pendingProperty];
  if (pending?.updateKey === state.job.updateKey) {
    // The same rows under a newer plan, whose pairs may have turned back and restarted since.
    if (pending !== state.job) acknowledgeLodPublication(view.chunkLodStates, pending.plan?.entries);
    view[pendingProperty] = null;
  }
  return true;
}

export function cancelStagedViewRebuild(view) {
  view.stagedRebuild?.builder.cancel();
  view.stagedRebuild = null;
}
