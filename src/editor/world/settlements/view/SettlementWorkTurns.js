/** Milliseconds between turns up to which the least slice is enough: smooth frames get nothing extra. */
const SMOOTH_MS = 50;
/** Share of any longer wait a starved town may work, so slow frames do not stretch its loading. */
const STARVED_SHARE = 0.08;
const STARVED_MAX_MS = 40;
/**
 * Share of the time since its last turn while the game loads. A town drawn early makes every later
 * frame heavy, and at the play share its rooms then took two minutes with nothing else left to do.
 */
const LOADING_SHARE = 0.25;

/**
 * Milliseconds a starved slice may take. A fixed slice shrank to nothing beside a
 * slow frame: at 1.5 frames a second 2 ms every other frame never paved a town.
 *
 * @param {number} elapsedMs since the town last had a turn
 * @param {number} floorMs least it gets
 * @param {boolean} [loading] whether the game is loading rather than being played
 */
export function starvedSliceMs(elapsedMs, floorMs, loading = false) {
  if (loading) return Math.min(STARVED_MAX_MS, Math.max(floorMs, elapsedMs * LOADING_SHARE));
  return Math.min(STARVED_MAX_MS, floorMs + Math.max(0, elapsedMs - SMOOTH_MS) * STARVED_SHARE);
}

/**
 * Whose turn a slice is while a site still prepares: its streets and rooms, or a
 * building the worker has finished. Waiting for the site to end first left finished
 * buildings queued behind it, and the town stood as its flat skyline.
 */
export class SettlementWorkTurns {
  constructor() {
    this.servedAt = null;
    this.selectedAt = null;
    this.buildingNext = false;
  }

  /** Budget of a starved slice starting `now`, which counts as a turn. */
  begin(now, floorMs, loading = false) {
    const elapsed = this.servedAt === null ? 0 : now - this.servedAt;
    this.servedAt = now;
    return starvedSliceMs(elapsed, floorMs, loading);
  }

  /** Budget of this frame's selection beyond its one certain slice: none on a smooth frame. */
  beginSelection(now) {
    const elapsed = this.selectedAt === null ? 0 : now - this.selectedAt;
    this.selectedAt = now;
    return starvedSliceMs(elapsed, 0);
  }

  /** Whether this slice installs a building ahead of the site's own job. */
  takeBuildingTurn() {
    const building = this.buildingNext;
    this.buildingNext = !building;
    return building;
  }
}
