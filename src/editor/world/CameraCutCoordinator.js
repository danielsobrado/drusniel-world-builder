import { partitionDestinationKey, destinationTerrainPublished } from './DestinationTerrainReadiness.js';
import { SettlementSamplingPreparation } from './settlements/SettlementSamplingPreparation.js';

/** Atomically replace residency, rebase and pose; collision preparation resumes input. */
export class CameraCutCoordinator {
  constructor({ terrainView, playerController, viewModeController, shiftWorld = () => {},
    refreshObjects = () => {}, notifyCut = () => {}, now = () => performance.now(),
    nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve)), timeoutMs = 120000 }) {
    Object.assign(this, { terrainView, playerController, viewModeController, shiftWorld,
      refreshObjects, notifyCut, now, nextFrame, timeoutMs });
    this.generation = 0;
    this.active = false;
    this.disposed = false;
    this.recoveryPending = null;
    this.recoveryDestinationKey = null;
  }

  async cut({ x, z, yaw = 0, pitch = 0, mode = 'player', heightAboveGround = 1.7, stagedExit = false }) {
    if (![x, z, yaw, pitch, heightAboveGround].every(Number.isFinite)
        || heightAboveGround <= 0 || !['player', 'fly'].includes(mode)
        || (mode === 'player' && heightAboveGround !== 1.7)) throw new Error('Invalid camera cut pose.');
    if (this.disposed) throw new Error('Camera cut coordinator is disposed.');
    this.terrainView.endExitRing?.(this.generation);
    const generation = ++this.generation;
    const startedAt = this.now();
    const player = this.playerController;
    this.active = true;
    player.cutBlocked = true;
    player.resetInput?.();
    const store = this.terrainView.worldStore, source = store?.generator;
    const sampling = store?.chunkWorker ? new SettlementSamplingPreparation(store) : null;
    const teleportSource = this.terrainView.worldPartition?.createTeleportSource?.({ x, z }, {
      safetyRadius: 1,
      ttlMs: this.timeoutMs,
      now: startedAt,
    }) ?? null;
    try {
      if (sampling) {
        const cellX = x / store.tileSize, cellZ = -z / store.tileSize;
        const bounds = { minX: cellX - 2, maxX: cellX + 2, minZ: cellZ - 2, maxZ: cellZ + 2 };
        for (;;) {
          let units = 0;
          if (sampling.prepare(bounds, () => ++units > 16)) break;
          if (generation !== this.generation || this.disposed || store.generator !== source) return { cancelled: true };
          if (this.now() - startedAt >= this.timeoutMs) throw new Error('Camera cut terrain preparation timed out.');
          await this.nextFrame();
        }
        if (generation !== this.generation || this.disposed || store.generator !== source) return { cancelled: true };
      }
      // No await until the new resident descriptors, origin and camera agree.
      this.recoveryPending = 'retry';
      const gated = stagedExit && mode === 'player';
      if (gated) this.terrainView.beginExitRing?.(generation);
      this.terrainView.cutToCanonical({ x, z }, startedAt);
      const origin = this.terrainView.floatingOrigin;
      const shift = this.terrainView.updateFloatingOrigin(origin.toRender(x, z));
      if (shift) this.shiftWorld(shift);
      const render = origin.toRender(x, z);
      if (mode === 'fly') {
        const harness = player.harnessActive;
        player.harnessActive = false;
        try {
          this.viewModeController.setMode('fly');
        } finally {
          player.harnessActive = harness;
        }
        const camera = this.viewModeController.freeFly.camera;
        camera.position.set(render.x, this.terrainView.getWorldHeight(render.x, render.z) + heightAboveGround, render.z);
        camera.rotation.set(pitch, yaw, 0, 'YXZ');
        this.viewModeController.freeFly.euler.copy(camera.rotation);
        camera.updateMatrixWorld();
      } else {
        this.viewModeController.setMode('player', { spawn: render });
        player.setPose({ ...render, yaw, pitch });
        this.viewModeController.thirdPersonCamera?.reset();
      }
      this.refreshObjects();
      this.notifyCut();
      this.recoveryPending = mode === 'player' ? 'collision' : null;
      this.recoveryDestinationKey = mode === 'player' ? partitionDestinationKey(this.terrainView, { x, z }, gated) : null;
      while (mode === 'player' && (!player.getStatus().collision.ready
          || !destinationTerrainPublished(this.terrainView, this.recoveryDestinationKey))) {
        if (generation !== this.generation || this.disposed) return { cancelled: true };
        if (this.now() - startedAt >= this.timeoutMs) {
          const reason = !player.getStatus().collision.ready ? 'collision' : 'destination terrain';
          throw new Error(`Camera cut ${reason} preparation timed out.`);
        }
        await this.nextFrame();
      }
      if (generation !== this.generation || this.disposed) return { cancelled: true };
      this.recoveryPending = null;
      this.recoveryDestinationKey = null;
      return { cancelled: false, generation };
    } finally {
      if (stagedExit) this.terrainView.endExitRing?.(generation);
      teleportSource?.release?.();
      sampling?.dispose();
      if (generation === this.generation) {
        this.active = false;
        player.cutBlocked = this.recoveryPending !== null;
      }
    }
  }

  recoverIfReady() {
    if (this.disposed || this.active || this.recoveryPending !== 'collision') return;
    if (!this.playerController.getStatus().collision.ready
        || !destinationTerrainPublished(this.terrainView, this.recoveryDestinationKey)) return;
    this.recoveryPending = null;
    this.recoveryDestinationKey = null;
    this.playerController.resetInput?.();
    this.playerController.cutBlocked = false;
  }

  dispose() {
    this.disposed = true;
    this.terrainView?.endExitRing?.(this.generation);
    this.generation += 1;
    this.recoveryPending = null;
    this.recoveryDestinationKey = null;
    this.active = false;
    this.playerController.cutBlocked = false;
  }
}
