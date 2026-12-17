import { watchClusterEdits } from './ClusterEdits.js';
import { Group } from 'three/webgpu';
import { disposeRenderableObject } from '../../../render/disposeRenderableObject.js';
import { WAIT_FOR_DRAW_PREPARATION } from '../../../render/preparation/StagedDrawPublication.js';
import { PerfCounters } from '../../performance/qa/PerfCounters.js';
import { RegionalBuilds } from './RegionalBuilds.js';
import { regionalSamples } from './RegionalSamples.js';
import { regionalMaterial, selectRegion, stageRegion } from './RegionalBatch.js';

export function regionalTargets(focus, ahead, options) {
  const size = options.regionMeters;
  const radius = options.outerMeters + Math.SQRT1_2 * size;
  const targets = [];
  for (let j = Math.floor((focus.z-radius)/size); j <= Math.floor((focus.z+radius)/size); j++) {
    for (let i = Math.floor((focus.x-radius)/size); i <= Math.floor((focus.x+radius)/size); i++) {
      const x = (i+0.5)*size, z = (j+0.5)*size;
      const d = Math.hypot(x - focus.x, z - focus.z);
      if (d > radius) continue;
      const score = d + (ahead ? Math.hypot(x-ahead.x, z-ahead.z) : 0);
      targets.push({ clusterId: `hlod:regional:L3:${i}:${j}`, origin: { x, z }, score });
    }
  }
  return targets.sort((a,b) => a.score - b.score).slice(0, options.residentLimit);
}

export class RegionalHlodView {
  constructor({ terrain, backdrop, towns, rocks, canopy, config, cache }) {
    this.terrain = terrain;
    this.backdrop = backdrop;
    this.config = config;
    this.options = config.options;
    this.sources = { towns, rocks, canopy, hysteresis: config.hysteresisRatio };
    this.root = new Group();
    this.root.name = 'regional-hlod';
    terrain.scene.add(this.root);
    this.material = regionalMaterial(this.options);
    this.builds = new RegionalBuilds(cache);
    this.regions = new Map();
    this.unsubscribe = watchClusterEdits(backdrop.worldStore, this.options.regionMeters, 0, (i, j) => {
      const job = this.regions.get(`hlod:regional:L3:${i}:${-j-1}`);
      if (job) this.retire(job);
      this.nextEval = 0;
    }, () => this.clear());
    this.nextEval = 0;
    this.targets = [];
  }

  retire(job) {
    if (this.builds.pending === job) this.builds.cancel();
    job.steps?.return();
    this.dropMesh(job);
    if (job.previous) this.dropMesh(job.previous);
    this.regions.delete(job.clusterId);
  }

  dropMesh(job) {
    if (job.mesh) disposeRenderableObject(job.mesh, { drawPreparation: this.terrain.drawPreparation });
    job.mesh = null;
  }

  refresh() {
    this.builds.cancel();
    for (const [id, job] of this.regions) {
      job.steps?.return();
      const previous = job.mesh ? job : job.previous;
      if (previous) previous.previous = null;
      this.regions.set(id, { clusterId: id, origin: job.origin, state: 'queued', previous });
    }
    this.nextEval = 0;
  }

  clear() {
    for (const job of this.regions.values()) this.retire(job);
    this.targets = [];
    this.nextEval = 0;
  }

  reconcile(focus) {
    const { towns } = this.sources;
    this.targets = regionalTargets(focus, towns.predictedFocus, this.options);
    const wanted = new Set(this.targets.map(t => t.clusterId));
    for (const job of this.regions.values()) {
      if (!wanted.has(job.clusterId)) this.retire(job);
    }
    for (const target of this.targets) {
      if (!this.regions.has(target.clusterId)) this.regions.set(target.clusterId, { ...target, state: 'queued' });
    }
  }

  advance(shouldYield) {
    const end = performance.now() + this.options.sliceMs;
    const spent = () => shouldYield() || performance.now() >= end;
    if (spent()) return;
    this.builds.advance(spent);
    for (const { clusterId } of this.targets) {
      if (spent()) return;
      const job = this.regions.get(clusterId);
      if (!job) continue;
      if (job.state === 'queued' && !this.builds.pending) {
        job.state = 'sampling';
        job.steps = regionalSamples(this.backdrop, this.field, job, this.options, this.config);
      }
      if (job.state === 'sampling' && !this.builds.pending) {
        while (!spent()) {
          const step = job.steps.next();
          if (!step.done) continue;
          job.steps = null;
          job.samples = step.value;
          job.hasTowns = job.samples[0]?.kind === 'town';
          job.state = job.samples.length ? 'building' : 'empty';
          if (job.samples.length) this.builds.submit(job);
          break;
        }
      }
      if (job.state !== 'staging') continue;
      job.steps ??= stageRegion(job, this.root, this.material, this.terrain.drawPreparation);
      while (!spent()) {
        const step = job.steps.next();
        if (step.value === WAIT_FOR_DRAW_PREPARATION) break;
        if (step.done) {
          job.steps = null;
          PerfCounters.inc('regionalHlodInstalled');
          return;
        }
      }
    }
  }

  update(focus, now, camera, height, scale, shouldYield) {
    const view = this.backdrop;
    if (!view.mesh.visible || !view.forest || !camera || !(height > 0)) {
      if (this.regions.size) this.clear();
      return;
    }
    const version = view.geometry.attributes.position.version;
    const { towns } = this.sources;
    const field = towns.enabled ? view.generator?.settlementField ?? null : null;
    if (version !== this.version || this.field !== field) {
      if (this.generator === view.generator) this.refresh();
      else this.clear();
      this.generator = view.generator;
      this.version = version;
      this.field = field;
    }
    const defer = this.terrain.interiorCells?.budget?.deferProxySelection(now);
    const evaluate = !defer && now >= this.nextEval;
    if (evaluate) {
      this.nextEval = now + 1000 / this.config.evaluationHz;
      const stride = this.options.regionMeters / this.options.samplesPerSide;
      if (!this.targets.length || Math.hypot(focus.x - this.lastX, focus.z - this.lastZ) >= stride
          || this.regions.size !== this.targets.length) {
        this.reconcile(focus);
        this.lastX = focus.x;
        this.lastZ = focus.z;
      }
    }
    const started = performance.now();
    this.advance(shouldYield);
    PerfCounters.inc('regionalHlodPrepareMs', performance.now() - started);
    // Keep staging under the usual slice budget, even while the camera cannot see the region.
    if (defer) return;
    const origin = this.terrain.floatingOrigin.getState();
    let batches = 0, triangles = 0, pending = 0;
    for (const job of this.regions.values()) {
      if (!job.mesh && job.state !== 'empty' && job.state !== 'failed') pending++;
      if (job.previous && (job.mesh || job.state === 'empty')) {
        this.dropMesh(job.previous);
        job.previous = null;
      }
      const region = job.previous ?? job;
      if (!region.mesh) continue;
      region.mesh.position.set(region.origin.x-origin.x, 0, region.origin.z-origin.z);
      if (evaluate || !region.selected || region.hasTowns) {
        selectRegion(region, focus, camera, height, this.options, scale, this.sources);
        region.selected = true;
      }
      if (region.mesh.visible) {
        batches++;
        triangles += region.mesh.geometry.drawRange.count / 3;
      }
    }
    PerfCounters.set('regionalHlodPending', pending);
    PerfCounters.set('regionalHlodBatches', batches);
    PerfCounters.set('regionalHlodTriangles', triangles);
    PerfCounters.set('regionalHlodResident', this.regions.size);
  }

  dispose() {
    this.unsubscribe?.();
    this.clear();
    this.builds.cancel();
    this.material.dispose();
    this.root.removeFromParent();
  }
}
