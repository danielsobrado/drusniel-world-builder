// P10 adapter from resolved semantic anchors to visual events. Anchors come from their
// owners (hearth, flue, lantern, shoreline, fixture...) with an owner token; losing the
// token or unloading the cell cancels them. It emits through an injected function so
// the existing particle stack stays the one owner of simulation and drawing. No AI,
// sound, damage or new spells.
import { AnchorEmission, emissionPhase, spawnLanes } from './ambientEmission.js';

export class AmbientAnchorAdapter {
  /**
   * @param {{ profiles: ReturnType<import('./visualEffectProfiles.js').validateVisualEffectProfiles>,
   *   worldSeed: number|string, emitVisualEvent: (event: object) => void }} options
   */
  constructor({ profiles, worldSeed, emitVisualEvent }) {
    this.profiles = profiles;
    this.worldSeed = worldSeed;
    this.emitVisualEvent = emitVisualEvent;
    this.anchors = new Map();
    this.counters = { requested: 0, skippedTicks: 0, cancelled: 0, missingRow: 0 };
  }

  /**
   * Register or refresh an anchor. A changed revision restarts it at the current tick.
   * @param {{ ownerId: string, token: object, cell: string, revision: number, role: string,
   *   position: number[], basis?: number[][], bounds?: object, roomId?: string|null, validUntilTick?: number }} anchor
   */
  upsert(anchor, simSeconds) {
    const row = this.profiles.rows[anchor.role];
    if (!row) {
      this.counters.missingRow += 1;
      return false;
    }
    const existing = this.anchors.get(anchor.ownerId);
    if (existing && existing.anchor.revision === anchor.revision && existing.anchor.token === anchor.token) return true;
    const startTick = Math.floor(simSeconds * this.profiles.emissionHz);
    this.anchors.set(anchor.ownerId, {
      anchor,
      emission: new AnchorEmission({
        ownerId: anchor.ownerId, row, phase: emissionPhase(this.worldSeed, anchor.ownerId, anchor.role),
        startTick, hz: this.profiles.emissionHz, maxCatchUpTicks: this.profiles.maxCatchUpTicks,
      }),
    });
    return true;
  }

  /** Cancel every anchor of an unloaded cell. */
  unloadCell(cell) {
    for (const [id, entry] of this.anchors) {
      if (entry.anchor.cell !== cell) continue;
      this.anchors.delete(id);
      this.counters.cancelled += 1;
    }
  }

  /** Cancel anchors whose owner token is gone. */
  releaseOwner(ownerId) {
    if (this.anchors.delete(ownerId)) this.counters.cancelled += 1;
  }

  /** Advance to simulation time; pause by not advancing simSeconds. */
  update(simSeconds, { isOwnerAlive = () => true } = {}) {
    const tick = Math.floor(simSeconds * this.profiles.emissionHz);
    for (const [id, entry] of this.anchors) {
      const { anchor, emission } = entry;
      if (!isOwnerAlive(anchor.ownerId, anchor.token) || (anchor.validUntilTick !== undefined && tick > anchor.validUntilTick)) {
        this.anchors.delete(id);
        this.counters.cancelled += 1;
        continue;
      }
      const before = emission.skippedTicks;
      for (const spawn of emission.advance(simSeconds)) {
        this.counters.requested += 1;
        this.emitVisualEvent({
          ownerId: anchor.ownerId, roomId: anchor.roomId ?? null, row: emission.row, style: this.profiles.styles[emission.row.style],
          position: anchor.position, ordinal: spawn.ordinal, tick: spawn.tick,
          ...spawnLanes(this.worldSeed, anchor.ownerId, anchor.role, spawn.ordinal),
        });
      }
      this.counters.skippedTicks += emission.skippedTicks - before;
      if (emission.finished) this.anchors.delete(id);
    }
  }
}
