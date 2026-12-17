import { outside } from './cavernGeometry.js';

/** Bare floor left between two things that stand, and between one and a way. */
const GAP = 0.25;

const segmentDistance = ({ x, z }, { from, to }) => {
  const dx = to.x - from.x, dz = to.z - from.z;
  const t = Math.max(0, Math.min(1, ((x - from.x) * dx + (z - from.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - from.x - dx * t, z - from.z - dz * t);
};

/**
 * The floor of a cavern city: the ground there is, the ways kept open across it and what already
 * stands on it. Everything solid asks here for its place, so nothing can stand in a way, in
 * something else or over an edge.
 */
export class CavernFloor {
  /**
   * @param {object[]} places the ledge, the market and the districts
   * @param {{ from: object, to: object, width: number }[]} ways
   * @param {(place: object, x: number, z: number) => number} [outsideOf] metres a point is outside a place, negative inside
   */
  constructor(places, ways, outsideOf = outside) {
    this.places = places;
    this.outsideOf = outsideOf;
    this.ways = ways;
    this.solids = [];
  }

  /** Why a solid of `radius` cannot stand at `at`, or null when it can. */
  conflict(at, radius) {
    if (!this.places.some(place => this.outsideOf(place, at.x, at.z) <= -radius)) return 'edge';
    if (this.ways.some(way => segmentDistance(at, way) < way.width / 2 + radius + GAP)) return 'way';
    if (this.solids.some(other => Math.hypot(other.at.x - at.x, other.at.z - at.z) < other.radius + radius + GAP)) return 'occupied';
    return null;
  }

  /** Stands a solid at the first of `spots` that is free, and returns that spot; null when none is. */
  take(spots, radius, pointOf = spot => spot) {
    for (const spot of spots) {
      const at = pointOf(spot);
      if (this.conflict(at, radius)) continue;
      this.solids.push({ at, radius });
      return spot;
    }
    return null;
  }

  /** Stands something the place itself is built round, without asking. */
  found(at, radius) {
    this.solids.push({ at, radius });
  }
}
