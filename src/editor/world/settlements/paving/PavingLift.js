import { PlanGrid } from '../SettlementGeometry.js';

/** Edge value from which a surface frays: its height is given up over the rest, so that nobody steps off a kerb that is not there. */
const FRAYS_FROM = 0.5;
const CELL = 8;

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const mix = (a, b, t) => a + (b - a) * t;
const shown = (edge) => clamp01((1 - edge) / (1 - FRAYS_FROM));

/** `[offset, edge, crown]` of a cross-section at `offset`, between the stations its mesh has. */
function across(stations, offset) {
  const next = Math.max(1, stations.findIndex(([at]) => at >= offset));
  const [from, to] = [stations[next - 1], stations[next]];
  const t = clamp01((offset - from[0]) / (to[0] - from[0]));
  return from.map((value, index) => mix(value, to[index], t));
}

/**
 * How far a town's paving lies above its ground, for whoever stands on it. Written down by
 * `settlementPavingJob` as it lays each surface, so feet and stones cannot disagree.
 */
export class PavingLift {
  constructor() { this.grid = new PlanGrid(CELL); }

  /**
   * A stretch of ribbon between two cross-sections `{ x, z, half, cap, crown }`.
   * `stations` run from the middle out: `[offset, edge, crown]`, offsets as a share of `half`.
   */
  ribbon(height, a, b, stations) {
    const dx = b.x - a.x, dz = b.z - a.z, lengthSquared = dx * dx + dz * dz || 1;
    const liftAt = (x, z) => {
      const t = clamp01(((x - a.x) * dx + (z - a.z) * dz) / lengthSquared);
      const offset = Math.hypot(x - a.x - dx * t, z - a.z - dz * t) / mix(a.half, b.half, t);
      if (offset >= 1) return 0;
      const [, edge, crown] = across(stations, offset);
      return (height + crown * mix(a.crown, b.crown, t)) * shown(mix(a.cap ? 1 : edge, b.cap ? 1 : edge, t));
    };
    this.grid.insert(liftAt, (a.x + b.x) / 2, (a.z + b.z) / 2, Math.sqrt(lengthSquared) / 2 + Math.max(a.half, b.half));
  }

  /** Ground laid out to `reach` round a point; `edgeAt(x, z)` is 1 where it ends. */
  patch(height, x, z, reach, edgeAt) {
    this.grid.insert((px, pz) => height * shown(edgeAt(px, pz)), x, z, reach);
  }

  /** Metres of paving over the ground at plan (x, z); 0 where there is none. */
  at(x, z) {
    let lift = 0;
    for (const liftAt of this.grid.near(x, z, 0)) lift = Math.max(lift, liftAt(x, z));
    return lift;
  }
}

/** Kept with the plan, and let go with it. */
const lifts = new WeakMap();

export function keepPavingLift(plan, lift) { lifts.set(plan, lift); }

/** Metres of paving over the ground at plan (x, z); 0 too while the town's paving is not laid yet. */
export function pavingLiftAt(plan, x, z) { return lifts.get(plan)?.at(x, z) ?? 0; }
