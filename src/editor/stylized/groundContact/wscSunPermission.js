import { PerfCounters } from '../../performance/qa/PerfCounters.js';
import { foliageCalibration } from '../forest/foliageCalibration.js';
import { foliageLight } from '../forest/foliageLight.js';
import { sunCasterSource } from '../forest/sunCasterFeed.js';
import { certifySunPermission, rasterizeCasterShadows, sunAngles, sunBin } from '../forest/sunPermission.js';
import { vegetationResponseEnabled, vegetationResponseSettings } from '../forest/vegetationResponse.js';
import { WSC_CANOPY_BYTES } from '../worldSurfaceContext/WscCanopyCompanion.js';
import { createTerrainUpperBound } from './wscTerrainUpperBound.js';

/**
 * The tallest solid, above the floor it stands on, that the feed is asked for beyond the
 * window. A caster that tall, up-sun, shades the window from up to its height ÷ tan(sun
 * elevation) away; the feed must be ready over that whole reach or nothing is certified.
 */
export const MAX_SOLID_CASTER_METRES = 60;
const CASTER_BATCH = 32;

/**
 * V02 direct-sun permission for the published WSC window, in the companion's alpha.
 *
 * Zero first, proven later: whenever the window, the sun bin, the caster feed's revision or
 * the resident terrain changes, alpha is cleared in that same frame, and the new
 * certification is built row by row under the WSC deadline into a scratch buffer that is
 * published whole only when it finishes with the key unchanged. A blocker added, removed or
 * streamed late therefore never leaves a frame of stale permission behind.
 */
export class WscSunPermission {
  constructor({ resolution, terrainView, texture }) {
    this.resolution = resolution;
    this.terrainView = terrainView;
    this.texture = texture;
    this.scratch = new Uint8Array(resolution * resolution);
    this.blocked = new Uint8Array(resolution * resolution);
    this.publishedKey = null;
    this.cleared = true;
    this.job = null;
    this.stats = { certified: 0, blocked: 0, reason: 'idle', key: null };
  }

  /** Clears published permission now (a new window, or any input changed). */
  clear() {
    this.job = null;
    this.publishedKey = null;
    this.resetStats();
    if (this.cleared) return;
    const data = this.texture.image.data;
    for (let i = 3; i < data.length; i += 4) data[i] = 0;
    this.texture.needsUpdate = true;
    this.cleared = true;
    PerfCounters.inc('textureBytesUploaded', WSC_CANOPY_BYTES);
  }

  resetStats() {
    this.stats.certified = 0;
    this.stats.blocked = 0;
    this.stats.reason = 'uncertified';
    this.stats.key = null;
    PerfCounters.set('wscSunPermissionTexels', 0);
  }

  /** The window was republished with its alpha already zeroed: nothing certified stands. */
  windowReplaced() {
    this.resetStats();
    this.job = null;
    this.publishedKey = null;
    this.cleared = true;
  }

  /**
   * @param {{ originX: number, originZ: number, step: number, heights: Float64Array, generation: number }} window
   *   the published window (canonical metres, row-major heights)
   */
  update(window, deadline, publicationBudget = null) {
    if (!vegetationResponseEnabled('V02') || !window) { this.clear(); return; }
    const gaps = vegetationResponseSettings().gaps;
    const sun = foliageLight.sunDirection.value;
    if (!(sun.y > 0) || !Number.isFinite(sun.x + sun.y + sun.z)) { this.clear(); return; }
    const bin = this.bin = sunBin({ ...sunAngles([sun.x, sun.y, sun.z]), binDegrees: gaps.sunBinDegrees }, this.bin);
    const source = sunCasterSource();
    if (source !== this.source) {
      this.clear();
      this.source = source;
    }
    if (!source || source.familiesComplete === false) {
      this.stats.reason = source ? 'incomplete caster families' : 'missing caster source';
      return;
    }
    const margin = gaps.blockerMarginMetres + Math.hypot(gaps.branchMetres, gaps.leafMetres)
      + foliageCalibration.leafShadowEdge.value;
    const terrain = createTerrainUpperBound(this.terrainView, this.terrain);
    this.terrain = terrain;
    const key = `${window.generation}|${bin.key}|${gaps.sunBinDegrees}|${margin}|${source.revision()}|${terrain.revision}`;
    if (key !== this.publishedKey && key !== this.job?.key) {
      this.clear();
      if (performance.now() >= deadline) return;
      this.job = this.beginJob(key, window, bin, source, terrain, margin);
    }
    const job = this.job;
    if (!job) return;
    if (!job.done) {
      while (job.cursor < job.raster.casters.length) {
        if (performance.now() >= deadline) return;
        const end = Math.min(job.cursor + CASTER_BATCH, job.raster.casters.length);
        job.blockedCount += rasterizeCasterShadows(this.blocked, job.raster, job.cursor, end);
        job.cursor = end;
      }
      for (; job.row < this.resolution; job.row += 1) {
        if (performance.now() >= deadline) return;
        job.input.rowStart = job.row;
        job.input.rowEnd = job.row + 1;
        job.certified += certifySunPermission(this.scratch, job.input);
      }
      job.done = true;
    }
    if (job.certified && publicationBudget && !publicationBudget.canPublish(WSC_CANOPY_BYTES)) return;
    this.publish(job);
  }

  beginJob(key, window, bin, source, terrain, margin) {
    const res = this.resolution;
    const { originX, originZ, step, heights } = window;
    let floorMin = Infinity;
    for (let i = 0; i < heights.length; i++) if (heights[i] < floorMin) floorMin = heights[i];
    const job = { key, row: 0, certified: 0, done: false, reason: 'certifying', blockedCount: 0 };
    const unknown = reason => { job.reason = reason; job.done = true; this.scratch.fill(0); return job; };
    if (!Number.isFinite(floorMin) || !Number.isFinite(terrain.max)) return unknown('terrain not resident');
    if (bin.lowest[1] <= 0) return unknown('sun below the horizon');
    // Every solid that could shade the window: up to MAX_SOLID_CASTER_METRES over the highest
    // resident terrain, as far up-sun as any bin direction carries its shadow.
    const top = terrain.max + MAX_SOLID_CASTER_METRES;
    const region = { minX: originX, maxX: originX + res * step, minY: floorMin - 1, maxY: top, minZ: originZ, maxZ: originZ + res * step };
    for (const dir of bin.corners) {
      const reach = (top - floorMin) / dir[1];
      region.minX = Math.min(region.minX, originX + dir[0] * reach);
      region.maxX = Math.max(region.maxX, originX + res * step + dir[0] * reach);
      region.minZ = Math.min(region.minZ, originZ + dir[2] * reach);
      region.maxZ = Math.max(region.maxZ, originZ + res * step + dir[2] * reach);
    }
    const padding = margin + step * 0.5 + (top - floorMin) * bin.spread / bin.lowest[1];
    region.minX -= padding;
    region.maxX += padding;
    region.minZ -= padding;
    region.maxZ += padding;
    const casters = source.casters(region);
    if (!casters.ready) return unknown('casters not ready');
    const grid = { resolution: res, originX, originZ, step };
    this.blocked.fill(0);
    job.cursor = 0;
    job.raster = { ...grid, casters: casters.boxes, bin, floorMin, heights, marginMetres: margin };
    job.input = {
      ...grid, bin, blocked: this.blocked,
      floorHeight: (ix, iz) => heights[iz * res + ix],
      // A texel with a floor is a texel the WSC evaluated, canopy included.
      canopyKnown: (ix, iz) => Number.isFinite(heights[iz * res + ix]),
      terrainUpper: terrain.upper, maxTerrain: terrain.max, clearStart: terrain.clearStart,
    };
    return job;
  }

  publish(job) {
    if (job.certified) {
      const data = this.texture.image.data;
      for (let i = 0, j = 3; i < this.scratch.length; i++, j += 4) data[j] = this.scratch[i];
      this.texture.needsUpdate = true;
      PerfCounters.inc('textureBytesUploaded', WSC_CANOPY_BYTES);
    }
    this.cleared = job.certified === 0;
    this.publishedKey = job.key;
    if (job.reason === 'certifying') job.reason = 'complete';
    this.job = null;
    this.stats = { certified: job.certified, blocked: job.blockedCount, reason: job.reason, key: job.key };
    PerfCounters.set('wscSunPermissionTexels', job.certified);
  }
}
