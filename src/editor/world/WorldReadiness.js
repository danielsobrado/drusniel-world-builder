import { partitionDestinationKey, destinationTerrainPublished } from './DestinationTerrainReadiness.js';
import { PerfCounters } from '../performance/qa/PerfCounters.js';

/**
 * Scenery work that improves the view but never decides whether the player may
 * move: the far ring, the minimap and the ambient ground layers keep refining in
 * the background after release.
 */
export const OPTIONAL_SCENERY_BLOCKERS = Object.freeze(new Set(['farTerrain', 'minimap', 'ambientGround', 'valleyGround']));
/** Blockers that are GPU preparation (pipelines, uploads) rather than missing content. */
const GPU_SCENERY_BLOCKERS = new Set(['draws', 'materials']);

/**
 * Whether the world around the player is complete enough to play in, read from
 * the subsystems' own status — never from an empty queue alone. An idle chunk
 * queue says nothing about worker results, commits waiting to install, staged
 * scatter rebuilds or draws still compiling; each of those is checked here.
 *
 * Every read is a counter or a queue size: no scene traversal, so this is cheap
 * enough to ask once a frame while an entry is pending.
 */
export function readWorldReadiness({ terrainView, surface, playerController, camera }) {
  const terrain = terrainView.getStreamingStatus();
  const scenery = surface?.getPreparationStatus?.() ?? { ready: true, blockers: [], errors: [] };
  const collision = playerController.getStatus().collision;
  const reflections = surface?.reflections?.getPreparationStatus?.(camera, surface) ?? { ready: true };
  const construction = !(PerfCounters.get('constructionQueueDepth') > 0);

  const sceneryBlockers = [...(scenery.blockers ?? [])];
  if (scenery.pendingProceduralPrototypes > 0) sceneryBlockers.push('prototypes');
  if (scenery.materials > 0) sceneryBlockers.push('materials');
  const optional = sceneryBlockers.filter(name => OPTIONAL_SCENERY_BLOCKERS.has(name));
  const critical = sceneryBlockers.filter(name => !OPTIONAL_SCENERY_BLOCKERS.has(name) && name !== 'errors');

  const destinationKey = partitionDestinationKey(terrainView);
  const destinationPublished = destinationTerrainPublished(terrainView, destinationKey);
  const world = [];
  if (!destinationPublished) world.push('terrain:destination-not-published');
  if (!(terrain.resident > 0)) world.push('terrain:none-resident');
  if (terrain.loading > 0) world.push('terrain:loading');
  if (terrain.pendingCommits > 0) world.push('terrain:commits');
  if (!collision.ready) world.push('collision');
  const assets = critical.filter(name => !GPU_SCENERY_BLOCKERS.has(name)).map(name => `scenery:${name}`);
  if (!construction) assets.push('construction');
  const gpu = critical.filter(name => GPU_SCENERY_BLOCKERS.has(name)).map(name => `gpu:${name}`);
  if (!reflections.ready) gpu.push('reflections');

  const errors = scenery.errors ?? [];
  if (errors.length) assets.push('scenery:errors');
  const stages = { world: world.length === 0, assets: assets.length === 0, gpu: gpu.length === 0 };
  // Units of work still to do, for the entry's progress bar and its stall timeout: counts where
  // the subsystems report them (pipelines, loads, jobs), one per remaining blocker otherwise.
  const count = (value) => (Number.isFinite(value) ? value : 0);
  const work = count(terrain.loading) + count(terrain.pendingCommits) + Number(!collision.ready) + Number(!destinationPublished)
    + count(scenery.queueDepth) + count(scenery.fields) + count(scenery.meadow) + count(scenery.draws)
    + count(scenery.variants) + count(scenery.staged) + count(scenery.geology) + count(scenery.objects)
    + count(scenery.pendingProceduralPrototypes) + count(scenery.materials)
    + Number(!construction) + Number(!reflections.ready) + critical.length;
  return {
    ready: stages.world && stages.assets && stages.gpu,
    stages,
    blockers: [...world, ...assets, ...gpu],
    work,
    optional,
    errors,
    terrain: { resident: terrain.resident, loading: terrain.loading, capacity: terrain.capacity, pendingCommits: terrain.pendingCommits },
    worldPartition: terrain.worldPartition ?? null,
    destination: { key: destinationKey, published: destinationPublished },
    collision: collision.ready,
    reflections: reflections.ready,
    construction,
  };
}
