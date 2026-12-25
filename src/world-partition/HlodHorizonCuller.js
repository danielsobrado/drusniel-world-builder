/**
 * HlodHorizonCuller — conservative CPU terrain-ridge occlusion culler for distant
 * HLOD proxies (`LOD2` / `LOD3`), backed by `MinHeightPyramid` and interval-arithmetic
 * heightfield proofs (`src/render/visibility/TerrainHorizonOcclusion.js`).
 *
 * Performance & Safety Contract:
 *  1. With a `backdrop`, `advance` only ever asks a worker to rasterize the far terrain
 *     mesh that is on screen (`BackdropHorizon`). Without a mesh, a worker or a finished
 *     map it culls nothing; it never samples heights on the main thread instead.
 *  2. Without one, or in `buildNow` (tests, offline tools), a sliced grid build over the
 *     same quantized window (`1024 m` snap) samples `sampleHeight`: a sub-cell minimum
 *     minus `reliefMarginMeters`, so narrow passes and coarse LODs never cause false hides.
 *  3. While a pyramid is still building (or outside its bounds), `isBoxOccluded` always
 *     returns `false` (visible — zero holes).
 *  4. Camera positions are quantized to an `8 m x 4 m x 8 m` source volume (`sourceBox`),
 *     and answers are memoized per camera volume. Because `isTargetTerrainOccluded` proves
 *     occlusion from EVERY point inside `sourceBox`, cached answers are 100% exact throughout
 *     that camera cell at O(1) lookup cost.
 */

import { BackdropHorizon } from './BackdropHorizon.js';
import { MinHeightPyramid, isTargetTerrainOccluded } from '../render/visibility/TerrainHorizonOcclusion.js';
import { PerfCounters } from '../editor/performance/qa/PerfCounters.js';

const WINDOW_SNAP_METERS = 1024;

function quantizeWindowCenter(value) {
  return Math.round(value / WINDOW_SNAP_METERS) * WINDOW_SNAP_METERS;
}

export class HlodHorizonCuller {
  constructor({
    sampleHeight = null,
    getRevision = () => 0,
    enabled = true,
    minDistanceMeters = 512,
    radiusMeters = 3584,
    spacingMeters = 32,
    reliefMarginMeters = 4,
    cameraCellMeters = 8,
    cameraCellHeightMeters = 4,
    maxSubdivisions = 4,
    rowsPerSlice = 12,
    demandDriven = false,
    backdrop = null,
  } = {}) {
    this.backdrop = backdrop;
    this.raster = backdrop ? new BackdropHorizon() : null;
    this.demandDriven = demandDriven;
    this.requested = false;
    this.sampleHeight = sampleHeight;
    this.getRevision = getRevision;
    this.enabled = enabled !== false;
    this.minDistanceMeters = Math.max(64, minDistanceMeters);
    this.radiusMeters = Math.max(512, radiusMeters);
    this.spacingMeters = Math.max(16, spacingMeters);
    this.reliefMarginMeters = Math.max(0, reliefMarginMeters);
    this.cameraCellMeters = Math.max(2, cameraCellMeters);
    this.cameraCellHeightMeters = Math.max(1, cameraCellHeightMeters);
    this.maxTests = Math.max(4, 2 ** (Math.max(1, maxSubdivisions) + 1));
    this.rowsPerSlice = Math.max(1, rowsPerSlice);

    this.pyramid = null;
    this.pyramidCenter = null;
    this.pyramidRevision = null;
    this.eyeClears = null; // whether a map made from a drawn mesh proves anything for an eye
    this.buildJob = null;

    this.cameraCellKey = null;
    this.cameraSourceBox = null;
    this.resultCache = new Map(); // targetKey -> boolean
    this.stats = {
      tested: 0,
      culled: 0,
      cacheHits: 0,
      pyramidBuilds: 0,
      reusedCells: 0,
      cpuMs: 0,
    };
  }

  configure({
    enabled,
    minDistanceMeters,
    maxSubdivisions,
    sampleHeight,
    getRevision,
  } = {}) {
    if (enabled !== undefined) this.enabled = Boolean(enabled);
    if (Number.isFinite(minDistanceMeters) && minDistanceMeters > 0) {
      this.minDistanceMeters = minDistanceMeters;
    }
    if (Number.isInteger(maxSubdivisions) && maxSubdivisions >= 1) {
      this.maxTests = Math.max(4, 2 ** (maxSubdivisions + 1));
    }
    if (sampleHeight !== undefined) this.sampleHeight = sampleHeight;
    if (getRevision !== undefined) this.getRevision = getRevision;
    this.invalidate();
  }

  dispose() {
    this.invalidate();
    this.enabled = false;
  }

  invalidate() {
    this.raster?.dispose();
    this.requested = false;
    this.pyramid = null;
    this.pyramidCenter = null;
    this.pyramidRevision = null;
    this.eyeClears = null;
    this.buildJob = null;
    this.clearCameraCache();
  }

  clearCameraCache() {
    this.cameraCellKey = null;
    this.cameraSourceBox = null;
    this.resultCache.clear();
  }

  /**
   * Build the pyramid synchronously (useful for deterministic unit tests and offline tools).
   */
  buildNow(focus) {
    this.advance(focus, () => false, { maxSliceMs: Number.POSITIVE_INFINITY });
    while (this.buildJob) {
      this.advance(focus, () => false, { maxSliceMs: Number.POSITIVE_INFINITY });
    }
    return this.pyramid !== null;
  }

  /**
   * Incrementally maintain the coarse `MinHeightPyramid` within frame budgets.
   * @returns {boolean} whether there is a map to cull with
   */
  advance(focus, shouldYield = () => false, { maxSliceMs = 1.0 } = {}) {
    if (!this.enabled || !focus) return false;
    const inPlay = maxSliceMs !== Infinity;
    const rasterized = inPlay && this.raster !== null;
    if (!rasterized && typeof this.sampleHeight !== 'function') return false;
    if (this.demandDriven && inPlay && !this.requested) return false;
    const revision = this.getRevision();
    const snappedX = quantizeWindowCenter(focus.x);
    const snappedZ = quantizeWindowCenter(focus.z);

    const needsRebuild = !this.pyramid
      || this.pyramidRevision !== revision
      || !this.pyramidCenter
      || Math.hypot(snappedX - this.pyramidCenter.x, snappedZ - this.pyramidCenter.z) >= WINDOW_SNAP_METERS;

    if (!needsRebuild) {
      this.buildJob = null;
      this.requested = false;
      return true;
    }
    if (shouldYield()) return this.pyramid !== null;
    if (rasterized) {
      this.raster.request(this.backdrop(), this, { x: snappedX, z: snappedZ }, revision);
      return this.pyramidRevision === revision && this.pyramid !== null;
    }

    if (
      !this.buildJob
      || this.buildJob.revision !== revision
      || this.buildJob.centerX !== snappedX
      || this.buildJob.centerZ !== snappedZ
    ) {
      const halfSteps = Math.ceil(this.radiusMeters / this.spacingMeters);
      const size = halfSteps * 2 + 1;
      const previous = this.pyramidRevision === revision ? this.pyramid : null;
      const dx = (snappedX - this.pyramidCenter?.x) / this.spacingMeters;
      const dz = (snappedZ - this.pyramidCenter?.z) / this.spacingMeters;
      const reuse = this.demandDriven && previous && Number.isInteger(dx) && Number.isInteger(dz)
        && Math.abs(dx) < size && Math.abs(dz) < size;
      this.buildJob = {
        revision,
        centerX: snappedX,
        centerZ: snappedZ,
        originX: snappedX - halfSteps * this.spacingMeters,
        originZ: snappedZ - halfSteps * this.spacingMeters,
        size,
        heights: new Float32Array(size * size),
        nextIndex: 0,
        reuse: reuse ? { data: previous.levels[0].data, dx, dz } : null,
      };
    }

    const started = performance.now();
    const job = this.buildJob;
    const s = this.spacingMeters;
    const quarter = s * 0.25;
    const totalCells = job.size * job.size;
    const maxCells = this.rowsPerSlice * job.size;
    let cellsDone = 0;

    while (job.nextIndex < totalCells && cellsDone < maxCells) {
      if (cellsDone > 0 && (cellsDone & 3) === 0
          && (shouldYield() || performance.now() - started >= maxSliceMs)) break;
      const index = job.nextIndex;
      const zIndex = Math.floor(index / job.size);
      const xIndex = index - zIndex * job.size;
      if (job.reuse) {
        const { data, dx, dz } = job.reuse;
        const row = zIndex + dz, col = xIndex + dx;
        if (row >= 0 && row < job.size && col >= 0 && col < job.size) {
          const count = Math.min(job.size - xIndex, job.size - col);
          const start = row * job.size + col;
          job.heights.set(data.subarray(start, start + count), index);
          job.nextIndex += count;
          cellsDone += count;
          this.stats.reusedCells += count;
          continue;
        }
      }
      const worldZ = job.originZ + zIndex * s;
      const worldX = job.originX + xIndex * s;
      // Sample center + four quadrant offsets and take the minimum minus relief margin
      // so interpolated/sub-grid terrain passes are never overestimated.
      const h0 = this.sampleHeight(worldX, worldZ);
      const h1 = this.sampleHeight(worldX - quarter, worldZ - quarter);
      const h2 = this.sampleHeight(worldX + quarter, worldZ - quarter);
      const h3 = this.sampleHeight(worldX - quarter, worldZ + quarter);
      const h4 = this.sampleHeight(worldX + quarter, worldZ + quarter);
      const minH = Math.min(h0, h1, h2, h3, h4);
      job.heights[index] = Number.isFinite(minH)
        ? minH - this.reliefMarginMeters
        : -Infinity;
      job.nextIndex += 1;
      cellsDone += 1;
    }

    if (job.nextIndex >= totalCells && !shouldYield()) {
      const pyramid = new MinHeightPyramid(job.heights, job.size, job.size, job.originX, job.originZ, s);
      this.publish(pyramid, { x: job.centerX, z: job.centerZ }, job.revision);
    }

    const elapsed = performance.now() - started;
    this.stats.cpuMs += elapsed;
    PerfCounters.inc('hlodHorizonCpuMs', elapsed);
    return this.pyramid !== null;
  }

  publish(pyramid, center, revision, eyeClears = null) {
    this.pyramid = pyramid;
    this.eyeClears = eyeClears;
    this.pyramidCenter = center;
    this.pyramidRevision = revision;
    this.buildJob = null;
    this.requested = false;
    this.stats.pyramidBuilds += 1;
    PerfCounters.set('hlodHorizonReusedCells', this.stats.reusedCells);
    this.clearCameraCache();
  }

  #ensureCameraVolume(cameraWorldPos) {
    const cx = Math.floor(cameraWorldPos.x / this.cameraCellMeters);
    const cy = Math.floor(cameraWorldPos.y / this.cameraCellHeightMeters);
    const cz = Math.floor(cameraWorldPos.z / this.cameraCellMeters);
    const key = `${cx}:${cy}:${cz}`;
    if (key === this.cameraCellKey && this.cameraSourceBox) {
      return this.cameraSourceBox;
    }
    this.cameraCellKey = key;
    this.resultCache.clear();
    this.cameraSourceBox = {
      minX: cx * this.cameraCellMeters,
      maxX: (cx + 1) * this.cameraCellMeters,
      minY: cy * this.cameraCellHeightMeters,
      maxY: (cy + 1) * this.cameraCellHeightMeters + 0.5,
      minZ: cz * this.cameraCellMeters,
      maxZ: (cz + 1) * this.cameraCellMeters,
    };
    return this.cameraSourceBox;
  }

  /**
   * Returns `true` ONLY when terrain relief provably occludes 100% of `targetBox`
   * from every point in the current quantized camera cell.
   *
   * @param {string} targetKey stable cache key for this cluster/proxy bounds
   * @param {{ minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number }} targetBox
   *   canonical world-space AABB
   * @param {{ x: number, y: number, z: number }} cameraCanonicalPos canonical world-space camera position
   */
  isBoxOccluded(targetKey, targetBox, cameraCanonicalPos) {
    if (!this.enabled || !targetBox || !cameraCanonicalPos) return false;

    const midX = (targetBox.minX + targetBox.maxX) * 0.5;
    const midZ = (targetBox.minZ + targetBox.maxZ) * 0.5;
    const halfSpan = Math.hypot(targetBox.maxX - midX, targetBox.maxZ - midZ);
    const edgeDist = Math.max(
      0,
      Math.hypot(midX - cameraCanonicalPos.x, midZ - cameraCanonicalPos.z) - halfSpan,
    );
    if (edgeDist < this.minDistanceMeters) return false;

    this.requested = true;
    if (!this.pyramid || this.pyramidRevision !== this.getRevision()) return false;
    if (this.eyeClears && !this.eyeClears(cameraCanonicalPos)) return false;
    const sourceBox = this.#ensureCameraVolume(cameraCanonicalPos);
    if (targetKey) {
      const cached = this.resultCache.get(targetKey);
      // A proxy rebuilt under the same key may have grown: reuse the answer only for the same box.
      if (cached && cached.minX === targetBox.minX && cached.maxX === targetBox.maxX
          && cached.minY === targetBox.minY && cached.maxY === targetBox.maxY
          && cached.minZ === targetBox.minZ && cached.maxZ === targetBox.maxZ) {
        this.stats.cacheHits += 1;
        return cached.occluded;
      }
    }

    const started = performance.now();
    const occluded = isTargetTerrainOccluded(sourceBox, targetBox, this.pyramid, {
      maxTests: this.maxTests,
      margin: this.spacingMeters,
      slabs: 128,
    });
    const elapsed = performance.now() - started;
    this.stats.cpuMs += elapsed;
    this.stats.tested += 1;
    if (occluded) this.stats.culled += 1;
    if (targetKey) {
      const { minX, maxX, minY, maxY, minZ, maxZ } = targetBox;
      this.resultCache.set(targetKey, { minX, maxX, minY, maxY, minZ, maxZ, occluded });
    }
    PerfCounters.inc('hlodHorizonCpuMs', elapsed);
    PerfCounters.set('hlodHorizonTested', this.stats.tested);
    PerfCounters.set('hlodHorizonCulled', this.stats.culled);
    return occluded;
  }

  /**
   * Convenience wrapper for proxies that store a canonical sphere (`center: [x,y,z]`, `radius`).
   */
  isSphereOccluded(targetKey, sphereCenter, sphereRadius, cameraCanonicalPos) {
    if (!sphereCenter || !(sphereRadius >= 0)) return false;
    const r = sphereRadius;
    return this.isBoxOccluded(targetKey, {
      minX: sphereCenter.x - r,
      maxX: sphereCenter.x + r,
      minY: sphereCenter.y - r,
      maxY: sphereCenter.y + r,
      minZ: sphereCenter.z - r,
      maxZ: sphereCenter.z + r,
    }, cameraCanonicalPos);
  }
}
