import { acquireInitialInstanceHandoff } from '../../../../render/preparation/InitialInstancePreparation.js';
import { DRAW_PRIORITY } from '../../../../render/preparation/DrawPreparationPriority.js';

/**
 * Keeps the draws of resident plants that are out of view under preparation. Without it a
 * plant's pipeline would first be asked for when the player turns to it, and it would pop in.
 */
export class DetailPreparationLeases {
  constructor(acquire = acquireInitialInstanceHandoff) {
    this.acquire = acquire;
    this.leases = new Map();
  }

  /** @param {ReadonlyArray<ReadonlyArray<object>>} rows resident rows by prototype */
  hold(meshes, rows) {
    for (const [prototype, parts] of meshes.entries()) {
      if (!rows[prototype]?.length) continue;
      for (const mesh of parts) {
        if (this.leases.has(mesh)) continue;
        const lease = this.acquire(mesh, DRAW_PRIORITY.VISIBLE_SOON);
        if (lease) this.leases.set(mesh, lease);
      }
    }
  }

  poll() {
    for (const [mesh, lease] of this.leases) {
      if (!lease.ready()) continue;
      lease.release();
      this.leases.delete(mesh);
    }
  }

  dispose() {
    for (const lease of this.leases.values()) lease.release();
    this.leases.clear();
  }
}
