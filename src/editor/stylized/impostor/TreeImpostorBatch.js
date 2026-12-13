import { CpuTreeImpostorBatch } from './CpuTreeImpostorBatch.js';
import { GpuTreeImpostorBatch } from './GpuTreeImpostorBatch.js';
import { PerfCounters } from '../../performance/qa/PerfCounters.js';
import { environmentalQaFlag } from '../../performance/EnvironmentalQaFlags.js';

export class TreeImpostorBatch {
  constructor({ renderer, scene, atlas, capacity, name, gpuCulling, auxiliaryViews = false, ambientEffects = null, initialUploadSlicing = false, sharedMaterials = null }) {
    this.mode = 'cpu';
    this.batch = null;
    this.acceptedRecords = 0;
    if (gpuCulling && renderer.backend?.isWebGPUBackend) {
      try {
        this.batch = new GpuTreeImpostorBatch({
          renderer,
          scene,
          atlas,
          capacity,
          name,
          ambientEffects,
          initialUploadSlicing,
          getSharedMaterial: sharedMaterials?.getGpu ?? null,
          workgroupCompaction: environmentalQaFlag(renderer, 'impostorWorkgroupCompaction'),
        });
        this.mode = 'gpu';
      } catch (error) {
        console.warn('GPU tree impostor batch unavailable; using CPU culling.', error);
      }
    }
    if (!this.batch) {
      this.batch = new CpuTreeImpostorBatch({
        scene,
        atlas,
        capacity,
        name,
        ambientEffects,
        sharedMaterial: sharedMaterials?.getCpu?.() ?? null,
      });
    }
    this.auxiliary = auxiliaryViews
      ? new CpuTreeImpostorBatch({
        scene,
        atlas,
        capacity,
        name: `${name}-reflection`,
        ambientEffects,
        sharedMaterial: sharedMaterials?.getCpu?.() ?? null,
      })
      : null;
    if (this.auxiliary) this.auxiliary.mesh.visible = false;
  }

  setRecords(records) {
    this.acceptedRecords = this.batch.setRecords(records);
    this.auxiliary?.setRecords(records);
    return Object.freeze({
      mode: this.mode,
      requested: records.length,
      accepted: this.acceptedRecords,
      dropped: records.length - this.acceptedRecords,
    });
  }

  /** GPU record uploads join the same atomic scenery publication. CPU camera compaction remains separate. */
  *prepareRecords(records, stage) {
    const count = this.batch.iterateRecordPublication
      ? yield* this.batch.iterateRecordPublication(records, stage)
      : Math.min(records.length, this.batch.capacity);
    stage.finalizers.push(() => {
      this.acceptedRecords = this.batch.iterateRecordPublication ? count : this.batch.setRecords(records);
      this.auxiliary?.setRecords(records);
    });
    return { mode: this.mode, requested: records.length, accepted: count, dropped: records.length - count };
  }

  update(camera, origin, timestamp = 0, computeQueue = null, cameraView) {
    return Object.freeze({
      mode: this.mode,
      submitted: this.mode === 'gpu'
        ? this.batch.update(camera, origin, timestamp, computeQueue, cameraView)
        : this.batch.update(camera, origin, timestamp, cameraView),
      accepted: this.acceptedRecords,
    });
  }

  dispose() {
    this.batch.dispose();
    this.auxiliary?.dispose();
  }

  withCamera(camera, origin, timestamp, operation, cameraView) {
    if (!this.auxiliary) return operation();
    const visible = this.batch.mesh.visible, auxiliaryVisible = this.auxiliary.mesh.visible;
    try {
      const started = performance.now();
      try { this.auxiliary.update(camera, origin, timestamp, cameraView); }
      finally {
        const elapsed = performance.now() - started;
        PerfCounters.inc('treeImpostorAuxiliaryCpuMs', elapsed);
        PerfCounters.inc('treeImpostorAuxiliaryUpdates');
        PerfCounters.inc('treeImpostorAuxiliaryRecordsTested', this.auxiliary.lastCullRecordCount);
        if (this.auxiliary.lastCullReused) PerfCounters.inc('treeImpostorAuxiliaryCacheHits');
        PerfCounters.set('treeImpostorAuxiliaryMaxCpuMs', Math.max(PerfCounters.get('treeImpostorAuxiliaryMaxCpuMs'), elapsed));
      }
      this.batch.mesh.visible = false;
      return operation();
    } finally { this.batch.mesh.visible = visible; this.auxiliary.mesh.visible = auxiliaryVisible; }
  }
}
