import { validateRouteMetadata } from '../import/AzgaarRoutes.js';
import { addSwitchbacks } from './TrailSwitchbacks.js';
import { findBridgeSpans } from './TrailBridges.js';
import { deepenCuttings } from './TrailCuttings.js';

/**
 * Walkable roads and trails over the exaggerated relief (after grass-test's
 * LandscapePaths grading). Each Azgaar land route is smoothed into a curve,
 * and the ground along it is blended toward a profile whose gradient is
 * capped: cut through rises, filled over dips, within limits, with banks
 * that widen where the cut is deep.
 *
 * Routes run for hundreds of kilometres, far too long to trace up front in
 * every worker. A route is split into arcs of `arcMeters`; an arc's profile is
 * traced the first time something asks for a height on it, with its ends
 * pinned to the ground, so the result never depends on which arc was traced
 * first and neighbouring arcs meet exactly.
 *
 * Positions are world cells; widths and heights are metres.
 */
export const DEFAULT_TRAIL_GRADING = Object.freeze({
  roadWidthMeters: 6,
  trailWidthMeters: 3,
  /** Steepest rise or fall a graded path keeps, metres per metre. */
  maxGrade: 0.14,
  stepMeters: 8,
  arcMeters: 1024,
  maxCutMeters: 10,
  maxFillMeters: 4,
  /** Bank run at the path's edge, plus bankSlope metres per metre of cut or fill. */
  shoulderMeters: 3,
  bankSlope: 1.4,
  /** Deeper saddle cut allowed through high mountain passes; 0 uses maxCutMeters everywhere. */
  passMaxCutMeters: 0,
  /** Elevation in metres above which mountain-pass saddle cutting ramps in. */
  passElevationStartMeters: 250,
  /** Zig-zag half-width for switchbacks where the ground climbs too fast; 0 turns them off. */
  switchbackCorridorMeters: 48,
  /** Stretch whose end-to-end climb decides whether it needs switchbacks. */
  switchbackWindowMeters: 256,
  /** Closest spacing, along the route, between switchback hairpins. */
  switchbackMinLegMeters: 24,
  /** Deepest cutting through a short spur the cut limit would make the road climb over; 0 turns them off. */
  cuttingMaxCutMeters: 20,
  /** Longest run, along the road, that is cut through as a spur rather than climbed. */
  cuttingMaxLengthMeters: 200,
});

/** Switchbacks aim under maxGrade, leaving slack for arc pins and smoothing. */
const SWITCHBACK_GRADE_SHARE = 0.85;
/** Profiles hold a little under maxGrade, so sampling the road off the profile's own steps stays under it. */
const PROFILE_GRADE_SHARE = 0.95;

/** Catmull-Rom subdivisions per source segment: Azgaar's points are kilometres apart. */
const SUBDIVISIONS = 8;
/** Index buckets, in atlas pixels. */
const BUCKET_ATLAS_PIXELS = 2;

function smoothstep(edge0, edge1, value) {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const along = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t
    + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return { x: along(p0.x, p1.x, p2.x, p3.x), z: along(p0.z, p1.z, p2.z, p3.z) };
}

/** A route's polyline in cells, smoothed through its points. */
export function smoothRoute(points) {
  if (points.length < 3) return points;
  const result = [points[0]];
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[Math.max(0, index - 1)];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[Math.min(points.length - 1, index + 2)];
    for (let step = 1; step <= SUBDIVISIONS; step += 1) result.push(catmullRom(p0, p1, p2, p3, step / SUBDIVISIONS));
  }
  return result;
}

export function resolveTrailGrading(source) {
  if (source == null || source === false) return null;
  const grading = { ...DEFAULT_TRAIL_GRADING, ...(source === true ? {} : source) };
  validateTrailGrading(grading, 'import.azgaarTrails');
  return grading;
}

export function validateTrailGrading(grading, path) {
  const positive = ['roadWidthMeters', 'trailWidthMeters', 'maxGrade', 'stepMeters', 'arcMeters'];
  const nonNegative = ['maxCutMeters', 'maxFillMeters', 'shoulderMeters', 'bankSlope'];
  const optionalNonNegative = ['passMaxCutMeters', 'passElevationStartMeters',
    'switchbackCorridorMeters', 'switchbackWindowMeters', 'switchbackMinLegMeters',
    'cuttingMaxCutMeters', 'cuttingMaxLengthMeters'];
  if (!grading || positive.some((key) => !(Number.isFinite(grading[key]) && grading[key] > 0))
      || nonNegative.some((key) => !(Number.isFinite(grading[key]) && grading[key] >= 0))
      || optionalNonNegative.some((key) => grading[key] !== undefined && !(Number.isFinite(grading[key]) && grading[key] >= 0))
      || grading.arcMeters < grading.stepMeters * 2) {
    throw new Error(`${path} needs positive widths, grade, step and arc (arc ≥ two steps) and non-negative cut, fill and banks.`);
  }
}

export class TrailGrading {
  /**
   * @param {object} options
   * @param {object} options.source the macro source, with `routes` and bounds
   * @param {(x: number, z: number) => number} options.sampleTerrainHeight ungraded ground, metres
   * @param {object} options.grading resolved grading settings
   */
  constructor({ source, sampleTerrainHeight, grading }) {
    validateRouteMetadata(source.routes);
    this.sampleTerrainHeight = sampleTerrainHeight;
    // Worlds saved before a setting existed take its default.
    this.grading = { ...DEFAULT_TRAIL_GRADING, ...grading };
    this.metersPerCell = source.physical.widthMeters / source.bounds.widthCells;
    this.cellsPerBucket = source.bounds.widthCells / source.atlas.width * BUCKET_ATLAS_PIXELS;
    this.bounds = source.bounds;
    this.maxShoulderMeters = grading.shoulderMeters
      + Math.max(grading.maxCutMeters, grading.maxFillMeters, grading.passMaxCutMeters ?? 0) * grading.bankSlope;
    this.switchbackGrade = this.grading.maxGrade * SWITCHBACK_GRADE_SHARE;
    // A route whose points all coincide has no length to grade along (its arcs
    // would have zero spacing and trace NaN heights), so it is left out.
    this.routes = (source.routes ?? []).map((route, index) => this.createRoute(source, route, index))
      .filter((route) => route.length > 0);
    this.buckets = new Map();
    this.routes.forEach((route) => this.indexRoute(route));
    this.arcs = new Map();
  }

  createRoute(source, route, index) {
    const toCell = ([x, y]) => ({
      x: source.bounds.minCellX + x / source.atlas.width * source.bounds.widthCells,
      z: source.bounds.minCellZ + y / source.atlas.height * source.bounds.heightCells,
    });
    const points = this.withSwitchbacks(smoothRoute(route.points.map(toCell)));
    const distances = new Float64Array(points.length);
    for (let i = 1; i < points.length; i += 1) {
      distances[i] = distances[i - 1]
        + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z) * this.metersPerCell;
    }
    const width = route.group === 'roads' ? this.grading.roadWidthMeters : this.grading.trailWidthMeters;
    return { index, points, distances, length: distances[points.length - 1], halfWidth: width / 2 };
  }

  withSwitchbacks(points) {
    const { switchbackCorridorMeters, switchbackWindowMeters, switchbackMinLegMeters } = this.grading;
    if (!(switchbackCorridorMeters > 0 && switchbackWindowMeters > 0 && switchbackMinLegMeters > 0)) return points;
    return addSwitchbacks(points, {
      metersPerCell: this.metersPerCell,
      sampleHeight: this.sampleTerrainHeight,
      targetGrade: this.switchbackGrade,
      windowMeters: switchbackWindowMeters,
      corridorMeters: switchbackCorridorMeters,
      minLegMeters: switchbackMinLegMeters,
    });
  }

  bucketKey(bucketX, bucketZ) {
    return (bucketX + 1_048_576) * 2_097_152 + (bucketZ + 1_048_576);
  }

  indexRoute(route) {
    const reach = (route.halfWidth + this.maxShoulderMeters) / this.metersPerCell;
    const size = this.cellsPerBucket;
    for (let segment = 0; segment < route.points.length - 1; segment += 1) {
      const a = route.points[segment];
      const b = route.points[segment + 1];
      const minX = Math.floor((Math.min(a.x, b.x) - reach) / size);
      const maxX = Math.floor((Math.max(a.x, b.x) + reach) / size);
      const minZ = Math.floor((Math.min(a.z, b.z) - reach) / size);
      const maxZ = Math.floor((Math.max(a.z, b.z) + reach) / size);
      for (let bucketZ = minZ; bucketZ <= maxZ; bucketZ += 1) {
        for (let bucketX = minX; bucketX <= maxX; bucketX += 1) {
          const key = this.bucketKey(bucketX, bucketZ);
          const entries = this.buckets.get(key);
          if (entries) entries.push(route, segment);
          else this.buckets.set(key, [route, segment]);
        }
      }
    }
  }

  /**
   * Each route passing near a cell, at its point nearest the cell: the route,
   * distance (metres) and arclength (metres). One entry per route.
   */
  nearbyRoutes(x, z) {
    const entries = this.buckets.get(this.bucketKey(
      Math.floor(x / this.cellsPerBucket),
      Math.floor(z / this.cellsPerBucket),
    ));
    if (!entries) return [];
    return this.nearestRoutesFromSegments(entries, x, z);
  }

  /** Local route dressing needs every intersecting bucket, including narrow roads
   * between query sample points. Only indexed segments in this region are visited. */
  nearbyRoutesInBounds(x, z, radiusCells) {
    const size = this.cellsPerBucket;
    const entries = [];
    for (let bz = Math.floor((z - radiusCells) / size); bz <= Math.floor((z + radiusCells) / size); bz++) {
      for (let bx = Math.floor((x - radiusCells) / size); bx <= Math.floor((x + radiusCells) / size); bx++) {
        const bucket = this.buckets.get(this.bucketKey(bx, bz));
        if (bucket) entries.push(...bucket);
      }
    }
    return this.nearestRoutesFromSegments(entries, x, z);
  }

  /**
   * The paths crossing a circle, as the pieces of each that lie in it: its width in metres and points
   * in cells, no more than `stepMeters` apart, one past the circle at each cut end. In route order.
   */
  tracksNear(x, z, radiusCells, stepMeters = 6) {
    const size = this.cellsPerBucket;
    const segments = new Map();
    for (let bz = Math.floor((z - radiusCells) / size); bz <= Math.floor((z + radiusCells) / size); bz += 1) {
      for (let bx = Math.floor((x - radiusCells) / size); bx <= Math.floor((x + radiusCells) / size); bx += 1) {
        const bucket = this.buckets.get(this.bucketKey(bx, bz)) ?? [];
        for (let i = 0; i < bucket.length; i += 2) {
          if (!segments.has(bucket[i])) segments.set(bucket[i], new Set());
          segments.get(bucket[i]).add(bucket[i + 1]);
        }
      }
    }
    const inside = (point) => Math.hypot(point.x - x, point.z - z) <= radiusCells;
    const tracks = [];
    for (const route of [...segments.keys()].sort((a, b) => a.index - b.index)) {
      let piece = null;
      let last = -2;
      for (const segment of [...segments.get(route)].sort((a, b) => a - b)) {
        const a = route.points[segment], b = route.points[segment + 1];
        if (segment !== last + 1) piece = null;
        last = segment;
        const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) * this.metersPerCell / stepMeters));
        for (let step = piece ? 1 : 0; step <= steps; step += 1) {
          const at = (index) => ({ x: a.x + (b.x - a.x) * index / steps, z: a.z + (b.z - a.z) * index / steps });
          const point = at(step);
          if (inside(point)) {
            if (!piece) {
              piece = step > 0 ? [at(step - 1)] : [];
              tracks.push({ width: route.halfWidth * 2, points: piece });
            }
            piece.push(point);
          } else if (piece) {
            piece.push(point);
            piece = null;
          }
        }
      }
    }
    return tracks.filter(({ points }) => points.length > 1);
  }

  nearestRoutesFromSegments(entries, x, z) {
    const nearestByRoute = new Map();
    for (let i = 0; i < entries.length; i += 2) {
      const route = entries[i];
      const segment = entries[i + 1];
      const a = route.points[segment];
      const b = route.points[segment + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lengthSquared = dx * dx + dz * dz;
      const t = lengthSquared > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lengthSquared)) : 0;
      const distance = Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)) * this.metersPerCell;
      const best = nearestByRoute.get(route);
      if (!best || distance < best.distance) {
        const along = route.distances[segment] + (route.distances[segment + 1] - route.distances[segment]) * t;
        nearestByRoute.set(route, { route, distance, along });
      }
    }
    return [...nearestByRoute.values()];
  }

  /** The nearest route point to a cell: its route, distance (metres) and arclength (metres). */
  nearest(x, z) {
    let best = null;
    for (const candidate of this.nearbyRoutes(x, z)) {
      // Rank by distance past the path's edge, so a road beats a trail beside it.
      const rank = candidate.distance - candidate.route.halfWidth;
      if (!best || rank < best.rank) best = { ...candidate, rank };
    }
    return best;
  }

  pointAt(route, along) {
    const { points, distances } = route;
    let low = 0;
    let high = points.length - 1;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (distances[mid] <= along) low = mid;
      else high = mid;
    }
    const span = distances[high] - distances[low];
    const t = span > 0 ? (along - distances[low]) / span : 0;
    return { x: points[low].x + (points[high].x - points[low].x) * t, z: points[low].z + (points[high].z - points[low].z) * t };
  }

  /** Graded path heights along one arc, ends pinned to the ground. */
  traceArc(route, arc) {
    const { maxGrade, stepMeters, arcMeters, maxCutMeters, maxFillMeters } = this.grading;
    const start = arc * arcMeters;
    const end = Math.min(route.length, start + arcMeters);
    const count = Math.max(2, Math.ceil((end - start) / stepMeters) + 1);
    const spacing = (end - start) / (count - 1);
    const ground = new Float64Array(count);
    for (let i = 0; i < count; i += 1) {
      const point = this.pointAt(route, start + i * spacing);
      ground[i] = this.sampleTerrainHeight(point.x, point.z);
    }
    const profile = Float64Array.from(ground);
    // Where the pinned ends climb more than maxGrade allows, the arc takes just
    // the grade it needs, spread evenly, rather than one jump beside a pin.
    const needed = Math.abs(ground[count - 1] - ground[0]) / Math.max(end - start, 1e-6);
    const rise = Math.max(maxGrade * PROFILE_GRADE_SHARE, needed * 1.02) * spacing;
    const passMaxCut = Math.max(maxCutMeters, this.grading.passMaxCutMeters ?? 0);
    const passStart = this.grading.passElevationStartMeters ?? 250;
    const passes = passMaxCut > maxCutMeters ? 4 : 2;
    for (let pass = 0; pass < passes; pass += 1) {
      for (let i = 1; i < count - 1; i += 1) {
        profile[i] = Math.max(profile[i - 1] - rise, Math.min(profile[i - 1] + rise, profile[i]));
      }
      for (let i = count - 2; i > 0; i -= 1) {
        profile[i] = Math.max(profile[i + 1] - rise, Math.min(profile[i + 1] + rise, profile[i]));
      }
    }
    // Soften kinks, then hold the cut and fill limits (with deeper saddle cuts
    // allowed through high mountain passes so compressed ranges remain walkable).
    const smoothed = Float64Array.from(profile);
    const ideal = Float64Array.from(profile);
    for (let i = 1; i < count - 1; i += 1) {
      smoothed[i] = (profile[i - 1] + 2 * profile[i] + profile[i + 1]) / 4;
      ideal[i] = smoothed[i];
      const passWeight = passMaxCut > maxCutMeters
        ? smoothstep(passStart, passStart + 400, ground[i])
        : 0;
      const cutLimit = maxCutMeters + (passMaxCut - maxCutMeters) * passWeight;
      smoothed[i] = Math.max(ground[i] - cutLimit, Math.min(ground[i] + maxFillMeters, smoothed[i]));
    }
    // Short spurs held up by the cut limit are cut through instead of climbed.
    deepenCuttings({ ideal, clamped: smoothed, ground,
      maxCutMeters: this.grading.cuttingMaxCutMeters ?? 0,
      maxRunSamples: Math.floor((this.grading.cuttingMaxLengthMeters ?? 0) / spacing) });
    // Across ravines deeper than the fill limit the road rides a bridge deck
    // instead (`deck`, NaN elsewhere); the ground under it keeps the clamped bed.
    const { deck, spans } = findBridgeSpans({ ideal, clamped: smoothed, ground, fillLimit: maxFillMeters, maxRise: rise });
    return { start, spacing, heights: smoothed, deck, bridges: spans };
  }

  tracedArc(route, along) {
    const arc = Math.min(Math.floor(along / this.grading.arcMeters), Math.max(0, Math.ceil(route.length / this.grading.arcMeters) - 1));
    const key = route.index * 1_000_003 + arc;
    let traced = this.arcs.get(key);
    if (!traced) {
      traced = this.traceArc(route, arc);
      this.arcs.set(key, traced);
    }
    return traced;
  }

  profileAt(route, along) {
    const traced = this.tracedArc(route, along);
    const position = Math.max(0, Math.min(traced.heights.length - 1, (along - traced.start) / traced.spacing));
    const low = Math.floor(position);
    const high = Math.min(traced.heights.length - 1, low + 1);
    return traced.heights[low] + (traced.heights[high] - traced.heights[low]) * (position - low);
  }

  /** Bridge deck height at an arclength, or null off a bridge span. */
  bridgeDeckAt(route, along) {
    const traced = this.tracedArc(route, along);
    const position = Math.max(0, Math.min(traced.deck.length - 1, (along - traced.start) / traced.spacing));
    const low = Math.floor(position);
    const high = Math.min(traced.deck.length - 1, low + 1);
    const deck = traced.deck[low] + (traced.deck[high] - traced.deck[low]) * (position - low);
    return Number.isNaN(deck) ? null : deck;
  }

  /**
   * Bridge spans on a route whose arcs touch [along - reach, along + reach]:
   * bank arclengths and deck heights, metres.
   */
  bridgeSpansNear(route, along, reachMeters) {
    const { arcMeters } = this.grading;
    const lastArc = Math.max(0, Math.ceil(route.length / arcMeters) - 1);
    const spans = [];
    for (let arc = Math.max(0, Math.floor((along - reachMeters) / arcMeters));
      arc <= Math.min(lastArc, Math.floor((along + reachMeters) / arcMeters)); arc += 1) {
      const traced = this.tracedArc(route, arc * arcMeters);
      for (const [a, b] of traced.bridges) {
        spans.push({ startAlong: traced.start + a * traced.spacing, endAlong: traced.start + b * traced.spacing,
          deckStart: traced.deck[a], deckEnd: traced.deck[b] });
      }
    }
    return spans;
  }

  /** Deck height of a bridge whose roadway covers a cell, or null. */
  deckAt(x, z) {
    const nearest = this.nearest(x, z);
    if (!nearest || nearest.distance > nearest.route.halfWidth) return null;
    return this.bridgeDeckAt(nearest.route, nearest.along);
  }

  /**
   * The ground at a cell with any path graded into it.
   *
   * Every route near the cell pulls the ground toward its own profile by its
   * own bank weight, and the pulls are summed. Where two paths cross or run
   * side by side, their profiles differ — one may be cut through a ridge the
   * other runs along the top of — so handing the cell to whichever route is
   * nearer left a step along the line where they tie. Summed, the ground ramps
   * between them; once the weights add past one (both paths' full width) it is
   * their weighted mean, so a crossing sits between the two profiles. With a
   * single route this is exactly that route's own blend.
   */
  grade(x, z, height) {
    let totalWeight = 0;
    let pull = 0;
    for (const { route, distance, along } of this.nearbyRoutes(x, z)) {
      if (distance > route.halfWidth + this.maxShoulderMeters) continue;
      const path = this.profileAt(route, along);
      // `height` is the ground here, not on the centre line, so across a hillside
      // it can differ from the path by far more than the cut and fill limits.
      // Capped at the reach the check above uses, so the bank has always
      // finished blending where the shaping stops; uncapped it would still be
      // pulling the ground part-way to the path there, and leave a step.
      const shoulder = Math.min(
        this.maxShoulderMeters,
        this.grading.shoulderMeters + Math.abs(path - height) * this.grading.bankSlope,
      );
      const weight = 1 - smoothstep(route.halfWidth, route.halfWidth + shoulder, distance);
      if (!(weight > 0)) continue;
      totalWeight += weight;
      pull += (path - height) * weight;
    }
    return totalWeight > 0 ? height + pull / Math.max(1, totalWeight) : height;
  }

  /** 0..1 how much of a cell is path, for surface painting. */
  pathCover(x, z) {
    const nearest = this.nearest(x, z);
    if (!nearest) return 0;
    return 1 - smoothstep(nearest.route.halfWidth * 0.6, nearest.route.halfWidth + 0.8, nearest.distance);
  }
}
