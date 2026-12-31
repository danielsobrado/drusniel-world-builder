import { frame } from '../../config/FrameArchitecture.js';
import { PerfCounters } from '../performance/qa/PerfCounters.js';
import { selectTerrainResidentDescriptors } from '../world/TerrainStreamingPlan.js';
import { nearSurfaceExit } from './LocationSurfaceExitWarmup.js';

const limits = frame.exit;

/** Warm the return point through the world's own page cache. No camera, terrain slot or scene is borrowed. */
export class SurfaceExitStage {
  constructor(view, createSampling, now = () => performance.now()) {
    Object.assign(this, { view, createSampling, now });
  }

  begin(anchor) {
    this.stop();
    const store = this.view.worldStore;
    if (!store?.chunkWorker || !Number.isFinite(anchor?.x) || !Number.isFinite(anchor?.z)) return;
    try {
      this.plan(anchor, store);
    } catch (error) {
      this.fail(this.visit, error);
    }
  }

  plan(anchor, store) {
    const { tileSize, chunkSize, generator, worldStateEpoch, baseTerrainRevision } = store;
    const radius = Math.min(limits.radius, this.view.streamingConfig.loadRadius);
    const { descriptors } = selectTerrainResidentDescriptors({
      focusWorld: anchor, tileSize, chunkSize, prefetchSeconds: 0, slotCount: this.view.slots.length,
      loadRadius: radius, unloadRadius: radius,
    });
    const x = anchor.x / tileSize, z = -anchor.z / tileSize;
    this.visit = { store, generator, worldStateEpoch, baseTerrainRevision, descriptors, index: 0,
      bounds: { minX: x - 2, maxX: x + 2, minZ: z - 2, maxZ: z + 2 },
      next: this.now() + limits.delayMs };
  }

  stop() {
    this.visit?.sampling?.dispose();
    this.visit = null;
  }

  /** @returns {boolean} whether the GPU warmup may use this frame: it waits for terrain staging, not for a faster device */
  update(timestamp, location, feet) {
    const visit = this.visit;
    if (!visit) return true;
    const { store } = visit;
    if (this.view.disposed || this.view.renderer?._isDeviceLost || store !== this.view.worldStore
        || store.generator !== visit.generator || store.worldStateEpoch !== visit.worldStateEpoch
        || store.baseTerrainRevision !== visit.baseTerrainRevision) {
      this.stop();
      return false;
    }
    const started = this.now(), elapsed = timestamp - visit.last;
    visit.last = timestamp;
    const slack = limits.frameMs - Math.max(0, started - timestamp) - limits.slackMs;
    if (!(elapsed > 0 && elapsed <= limits.frameMs && slack >= limits.budgetMs)) {
      PerfCounters.inc('locationSurface.pressureSkips');
      return true;
    }
    if (started < visit.next || visit.pending) return false;
    const near = nearSurfaceExit(location, feet, limits.approachMeters);
    if (visit.index >= (near ? visit.descriptors.length : 1)) return near;
    try {
      if (!visit.sampled) {
        visit.sampling ??= this.createSampling(store);
        visit.sampled = visit.sampling.prepare(visit.bounds, () => this.now() - started >= limits.budgetMs);
        return false;
      }
      const { chunkX, chunkZ } = visit.descriptors[visit.index];
      visit.pending = true;
      // An outstanding request may also belong to the live terrain. Never cancel it on the shared store.
      store.requestChunk(chunkX, chunkZ, { priority: visit.index }).then(() => {
        if (this.visit !== visit) return;
        visit.index++;
        visit.pending = false;
        PerfCounters.inc('locationSurface.stagedChunks');
      }, error => this.fail(visit, error));
    } catch (error) {
      this.fail(visit, error);
    } finally {
      const cost = this.now() - started;
      visit.next = started + limits.intervalMs + cost * limits.restFactor;
      PerfCounters.inc('locationSurface.stageCpuMs', cost);
    }
    return false;
  }

  fail(visit, error) {
    if (visit !== this.visit) return;
    this.stop();
    PerfCounters.inc('locationSurface.stageFailures');
    if (!error?.cancelled) console.warn('Surface prefetch stopped. Terrain will load on exit.', error);
  }
}
