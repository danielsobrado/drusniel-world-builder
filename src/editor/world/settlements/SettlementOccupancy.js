import { PlanGrid, rect, rectContains, rectCorners, rectsOverlap, segmentDistance } from './SettlementGeometry.js';

/** Steepest ground a pad may sit on, as metres of fall across its corners. */
const MAX_PAD_FALL = 3.2;
/** Metres between the points at which the ground under a footprint is asked about: the width of a map cell. */
const GROUND_STEP = 2;
/** Bucket size of the street index (m); street points are indexed at least this densely. */
const STREET_CELL = 16;

/**
 * Every street segment, bucketed by the cells it passes through (grown by its
 * street's half-width), so a footprint tests only the segments near it. The test is
 * the same one `rectHitsPolyline` makes, segment by segment, so plans are identical
 * to testing every street; a large city's plan stays near-linear in its building count.
 */
function indexStreets(streets) {
  const grid = new PlanGrid(STREET_CELL);
  for (const street of streets) {
    const halfWidth = street.width / 2;
    const { points } = street;
    for (let index = 1; index < points.length; index += 1) {
      const [ax, az] = points[index - 1];
      const [bx, bz] = points[index];
      const segment = { street, index, halfWidth, ax, az, bx, bz };
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (STREET_CELL / 2)));
      for (let step = 0; step <= steps; step += 1) {
        const t = step / steps;
        grid.insert(segment, ax + (bx - ax) * t, az + (bz - az) * t, halfWidth + STREET_CELL / 2);
      }
    }
  }
  return grid;
}

/** The sample points of one segment that rectHitsPolyline tests (its first point only on the first segment). */
function segmentSamplesHit(box, segment, reach) {
  const { ax, az, bx, bz } = segment;
  if (segment.index === 1 && rectContains(box, ax, az, reach)) return true;
  const length = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(1, Math.ceil(length / Math.max(0.5, reach)));
  for (let step = 1; step <= steps; step += 1) {
    const t = step / steps;
    if (rectContains(box, ax + (bx - ax) * t, az + (bz - az) * t, reach)) return true;
  }
  return false;
}

/**
 * rectHitsPolyline over the indexed segments near a box, with its exact semantics: a
 * street can hit only if its centreline comes within box.radius + reach, and then any
 * of its sample points inside the box grown by reach is a hit. Samples that can lie in
 * the grown box are within box.radius + reach * sqrt 2, inside the queried segments.
 */
function rectHitsStreets(box, segments, clearance) {
  const close = new Set();
  for (const segment of segments) {
    const reach = segment.halfWidth + clearance;
    if (segmentDistance(box.x, box.z, segment.ax, segment.az, segment.bx, segment.bz) <= box.radius + reach) {
      close.add(segment.street);
    }
  }
  if (close.size === 0) return false;
  for (const segment of segments) {
    if (close.has(segment.street) && segmentSamplesHit(box, segment, segment.halfWidth + clearance)) return true;
  }
  return false;
}

function sameFootprint(box, other) {
  return other && box.x === other.x && box.z === other.z && box.halfWidth === other.halfWidth
    && box.halfDepth === other.halfDepth && box.yaw === other.yaw;
}

/**
 * Everything already claimed in a plan: the map's roads, streets, the square and
 * accepted footprints. `fits` is the single rule every placement goes through, so
 * buildings, farms, fields, walls and props can never overlap one another, a
 * road or a street, and nothing is put in water or on a cliff.
 */
export class SettlementOccupancy {
  constructor({ streets, squares = [], roads = [], isBuildable, sampleHeight, maxPadFall = MAX_PAD_FALL, within = Infinity }) {
    this.streets = streets;
    /** The map's roads, which stay open whatever else a placement may stand on. */
    this.roadGrid = roads.length ? indexStreets(roads) : null;
    this.maxHalfRoad = roads.reduce((widest, road) => Math.max(widest, road.width / 2), 0);
    /** The town's squares ({ x, z, radius }), the market square at the origin first. */
    this.squares = squares;
    this.isBuildable = isBuildable;
    this.sampleHeight = sampleHeight;
    this.maxPadFall = maxPadFall;
    /** Metres from the centre inside which everything has to lie: the ground a town drains and keeps clear of trees. */
    this.within = within;
    this.grid = new PlanGrid(16);
    this.accessGrid = new PlanGrid(16);
    /** What lies straight before each door and window (openingZones), as boxes with their `kind`. */
    this.openingGrid = new PlanGrid(16);
    this.streetGrid = indexStreets(streets);
    /** Widest street's half-width: how far past a box a street centreline may still reach into it. */
    this.maxHalfStreet = streets.reduce((widest, street) => Math.max(widest, street.width / 2), 0);
    this.claimed = [];
  }

  /** Street segments that may come within `reach` of a point: a superset of the true hits. */
  segmentsNear(x, z, reach) {
    return this.streetGrid.near(x, z, reach);
  }

  /** Why `box` cannot be placed, or null when it can. `clearOfDoors`: it may stand on the way to a door, never before the door itself. */
  conflict(box, { clearance = 1.2, streetClearance = 0.8, ignoreStreets = false, ground = true, ignoreFootprint = null, ignoreFootprints = [], ignoreSquares = false, ignoreAccess = false, ignoreRoads = false, clearOfDoors = false } = {}) {
    // Nothing may reach into a square: its nearest edge must clear the rim.
    const reach = Math.min(box.halfWidth, box.halfDepth);
    if (!ignoreSquares && this.squares.some(({ x, z, radius }) => Math.hypot(box.x - x, box.z - z) < radius + reach)) return 'square';
    for (const other of this.grid.near(box.x, box.z, box.radius + clearance + 4)) {
      if (sameFootprint(other.box, ignoreFootprint) || (ignoreFootprints.length && ignoreFootprints.some(ignored => sameFootprint(other.box, ignored)))) continue;
      if (rectsOverlap(box, other.box, other.soft ? 0.2 : clearance)) return 'occupied';
    }
    if (!ignoreAccess) for (const access of this.accessGrid.near(box.x, box.z, box.radius + clearance)) {
      if (rectsOverlap(box, access, Math.max(0.3, clearance))) return 'access';
    }
    if (clearOfDoors && this.shuts(box, 'door')) return 'doorway';
    if (!ignoreRoads && this.onRoad(box)) return 'road';
    if (!ignoreStreets) {
      const near = this.segmentsNear(box.x, box.z, box.radius + (streetClearance + this.maxHalfStreet) * Math.SQRT2);
      if (rectHitsStreets(box, near, streetClearance)) return 'street';
    }
    if (!ground) return null;
    const corners = rectCorners(box), samples = [...corners, [box.x, box.z]];
    if (corners.some(([x, z]) => Math.hypot(x, z) > this.within)) return 'beyond';
    if (!samples.every(([x, z]) => this.isBuildable(x, z))) return 'water';
    const heights = samples.map(([x, z]) => this.sampleHeight(x, z));
    if (!heights.every(Number.isFinite) || Math.max(...heights) - Math.min(...heights) > this.maxPadFall) return 'slope';
    return this.isDry(box) ? null : 'water';
  }

  /** Whether a box reaches into one of the map's roads. */
  onRoad(box) {
    return this.roadGrid !== null && rectHitsStreets(box, this.roadGrid.near(box.x, box.z, box.radius + this.maxHalfRoad * Math.SQRT2), 0);
  }

  /** Whether all the ground under a box can be built on: a stream may cross it between two dry corners. */
  isDry(box) {
    const across = Math.max(1, Math.ceil(box.halfWidth * 2 / GROUND_STEP)), along = Math.max(1, Math.ceil(box.halfDepth * 2 / GROUND_STEP));
    for (let i = 0; i <= across; i += 1) {
      const u = (i / across * 2 - 1) * box.halfWidth;
      for (let j = 0; j <= along; j += 1) {
        const v = (j / along * 2 - 1) * box.halfDepth;
        if (!this.isBuildable(box.x + box.ax[0] * u + box.az[0] * v, box.z + box.ax[1] * u + box.az[1] * v)) return false;
      }
    }
    return true;
  }

  fits(box, options) {
    return this.conflict(box, options) === null;
  }

  /** The strips before a building's openings, where it stands, as plan boxes. */
  static before(box, zones) {
    const cos = Math.cos(box.yaw), sin = Math.sin(box.yaw);
    return zones.map(({ kind, x, z, sill = 0, width, depth, nx, nz }) => ({
      ...rect(box.x + cos * x + sin * z, box.z - sin * x + cos * z, width, depth, Math.atan2(cos * nx + sin * nz, cos * nz - sin * nx)), kind, sill,
    }));
  }

  /** Whether a box up to `top` metres high stands before an opening somebody has already; `kind` asks about doors or windows only. */
  shuts(box, kind = null, top = Infinity) {
    for (const zone of this.openingGrid.near(box.x, box.z, box.radius)) {
      if ((!kind || zone.kind === kind) && top > zone.sill && rectsOverlap(box, zone, 0)) return true;
    }
    return false;
  }

  /** Whether a building `top` metres to its eaves may stand at `box` with its doors and windows open to the air, and nobody else's shut by it. */
  opens(box, zones, top = Infinity) {
    if (this.shuts(box, null, top)) return false;
    for (const strip of SettlementOccupancy.before(box, zones)) {
      for (const { box: other, soft, top: height } of this.grid.near(strip.x, strip.z, strip.radius)) {
        if (!soft && height > strip.sill && rectsOverlap(strip, other, 0)) return false;
      }
    }
    return true;
  }

  reserveOpenings(box, zones) {
    for (const strip of SettlementOccupancy.before(box, zones)) this.openingGrid.insert(strip, strip.x, strip.z, strip.radius);
  }

  reserveAccess(box) {
    this.accessGrid.insert(box, box.x, box.z, box.radius + 0.3);
  }

  /** `top`: metres to the eaves of what stands there, where that is known. */
  claim(box, { soft = false, top = Infinity } = {}) {
    const entry = { box, soft, top };
    this.claimed.push(entry);
    this.grid.insert(entry, box.x, box.z, box.radius);
    return entry;
  }

  /**
   * A footprint whose front edge centre sits `setback` metres off a street at
   * (x, z), the street running along `along`, on `side` (+1 left, −1 right).
   */
  static frontage({ x, z, along, side, halfStreet, setback, width, depth }) {
    const normal = [Math.cos(along) * side, -Math.sin(along) * side];
    const offset = halfStreet + setback + depth / 2;
    // The front faces back toward the street.
    const yaw = Math.atan2(-normal[0], -normal[1]);
    return rect(x + normal[0] * offset, z + normal[1] * offset, width, depth, yaw);
  }
}
