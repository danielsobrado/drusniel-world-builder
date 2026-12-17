import { rectContains } from './SettlementGeometry.js';
import { STANDING_REACH, gradeSettlementIndex, indexPlan } from './SettlementPlanIndex.js';
import { placeLairs } from './SettlementLairs.js';
import { placeOutposts } from './SettlementOutposts.js';
import { planSettlement } from './SettlementPlanner.js';
import { settlementProfile } from './SettlementProfile.js';
import { roadsInPlan } from './SettlementRoads.js';
import { PerfCounters } from '../../performance/qa/PerfCounters.js';
import { SettlementPlanCache } from './SettlementPlanCache.js';

/** Ground kept clear (painted as street) round every footprint, in metres. */
const FOOTPRINT_CLEAR = 0.8;
/** The square is kept clear this far past its rim, up to the house fronts round it. */
const SQUARE_PAVED_MARGIN = 2.5;
const INDEX_BUCKET_METRES = 512;
/** Width of the edge over which a town's drained ground gives way to the country round it. */
const DRAINED_EDGE_METRES = 12;
/**
 * Coastal burgs often sit in the sea on the coarse terrain atlas, whose pixels
 * are kilometres wide on a planet-scale world. Such a burg is moved to the
 * nearest dry land: first in atlas-pixel steps (as the minimap snaps markers),
 * then refined locally until its centre stands on solid ground.
 */
const COARSE_LAND_RINGS = 4;
const FINE_LAND_SHIFT_METRES = 320;
const LAND_RING_METRES = 22;
const LAND_SHARE = 0.75;

/** Bearings, in plan space, at which the routes leave a circle round the burg. */
export function routeBearings(routes, center, radiusCells) {
  const bearings = [];
  for (const route of routes) {
    for (let index = 1; index < route.length; index += 1) {
      const [ax, az] = route[index - 1];
      const [bx, bz] = route[index];
      const da = Math.hypot(ax - center.cellX, az - center.cellZ) - radiusCells;
      const db = Math.hypot(bx - center.cellX, bz - center.cellZ) - radiusCells;
      if (Math.sign(da) === Math.sign(db) || da === db) continue;
      const t = da / (da - db);
      const x = ax + (bx - ax) * t - center.cellX;
      const z = az + (bz - az) * t - center.cellZ;
      bearings.push(Math.atan2(x, z));
    }
  }
  return bearings;
}

/**
 * Settlements laid into the terrain.
 *
 * Plans are made lazily the first time a query falls inside a settlement's
 * reach, and cached — so a terrain worker only ever plans the towns its chunks
 * touch. Two queries serve the generator: `cover` (street, square, walk or
 * footprint — drawn as the road tile, which also keeps grass and trees off it)
 * and `grade` (footprints flattened to their pad, blended at the edges).
 */
export class SettlementField {
  /** Immutable registry data stays shared; only nearby entries get mutable plan state. */
  static fromRegistry(registry, { sampleGround, isBuildable, architectureGrammar, tracksNear = () => null }) {
    const field = Object.create(SettlementField.prototype);
    Object.assign(field, { tileSize: registry.tileSize, worldSeed: registry.worldSeed,
      routes: registry.routes, landSearchStepCells: registry.landSearchStepCells,
      bucketCells: registry.bucketCells, registry, resolvedEntries: new Map(), sampleGround, isBuildable, architectureGrammar, tracksNear,
      planCache: new SettlementPlanCache() });
    const buckets = new Map();
    field.buckets = { get: key => {
      if (!buckets.has(key) && registry.buckets[key]) buckets.set(key, registry.buckets[key].map(index => field.entryAt(index)));
      return buckets.get(key);
    } };
    return field;
  }

  get entries() {
    return this._entries ??= this.registry.entries.map((_, i) => this.entryAt(i));
  }
  set entries(entries) { this._entries = entries; }

  entryAt(index) {
    if (!this.resolvedEntries.has(index)) {
      this.resolvedEntries.set(index, { ...this.registry.entries[index], plan: undefined, index: null });
    }
    return this.resolvedEntries.get(index);
  }

  findById(id) {
    if (!this.registry) return this.entries.find(entry => entry.settlement.id === id);
    const index = this.registry.ids[id];
    return index === undefined ? null : this.entryAt(index);
  }

  constructor({ settlements, tileSize, worldSeed, routes = [], sampleGround, isBuildable, architectureGrammar, landSearchStepCells = 0, tracksNear = () => null, lairs = null }) {
    this.tileSize = tileSize;
    this.worldSeed = worldSeed;
    this.architectureGrammar = architectureGrammar;
    this.routes = routes;
    this.sampleGround = sampleGround;
    this.isBuildable = isBuildable;
    /** The roads as they are laid and painted, or null in a world that does not grade them. */
    this.tracksNear = tracksNear;
    this.landSearchStepCells = landSearchStepCells;
    this.planCache = new SettlementPlanCache();
    const towns = settlements.map((source) => this.onLand(source)).filter(Boolean);
    const world = { worldSeed, tileSize, sampleGround, isBuildable, tracksNear }, places = [...towns, ...placeOutposts({ ...world, settlements: towns })];
    // `lairs`: the rules caves and camps are placed by, in a world that has them.
    this.entries = [...places, ...(lairs ? placeLairs({ ...world, settlements: places }, lairs) : [])].map((settlement) => ({ settlement, reachCells: settlementProfile(settlement).reach / tileSize, plan: undefined, index: null }));
    this.bucketCells = INDEX_BUCKET_METRES / tileSize;
    this.buckets = new Map();
    for (const entry of this.entries) {
      const { cellX, cellZ } = entry.settlement;
      const reach = entry.reachCells;
      for (let bx = Math.floor((cellX - reach) / this.bucketCells); bx <= Math.floor((cellX + reach) / this.bucketCells); bx += 1) {
        for (let bz = Math.floor((cellZ - reach) / this.bucketCells); bz <= Math.floor((cellZ + reach) / this.bucketCells); bz += 1) {
          const key = `${bx}:${bz}`;
          if (!this.buckets.has(key)) this.buckets.set(key, []);
          this.buckets.get(key).push(entry);
        }
      }
    }
  }

  entriesAt(cellX, cellZ) {
    return this.buckets.get(`${Math.floor(cellX / this.bucketCells)}:${Math.floor(cellZ / this.bucketCells)}`) ?? null;
  }

  /** Entries whose reach touches a circle, nearest first. Plans nothing. */
  entriesNear(cellX, cellZ, radiusCells) {
    const found = new Map();
    const span = radiusCells / this.bucketCells;
    for (let bx = Math.floor(cellX / this.bucketCells - span); bx <= Math.floor(cellX / this.bucketCells + span); bx += 1) {
      for (let bz = Math.floor(cellZ / this.bucketCells - span); bz <= Math.floor(cellZ / this.bucketCells + span); bz += 1) {
        for (const entry of this.buckets.get(`${bx}:${bz}`) ?? []) {
          if (found.has(entry)) continue;
          const distance = Math.hypot(entry.settlement.cellX - cellX, entry.settlement.cellZ - cellZ);
          if (distance <= radiusCells + entry.reachCells) found.set(entry, distance);
        }
      }
    }
    return [...found].sort((left, right) => left[1] - right[1]).map(([entry, distance]) => ({ entry, distance }));
  }

  /** Settlements whose reach touches a circle, with their plans. */
  near(cellX, cellZ, radiusCells) {
    const result = [];
    for (const entry of this.entries) {
      const distance = Math.hypot(entry.settlement.cellX - cellX, entry.settlement.cellZ - cellZ);
      if (distance <= radiusCells + entry.reachCells) result.push({ settlement: entry.settlement, plan: this.ensurePlan(entry).plan, distance });
    }
    return result.sort((left, right) => left.distance - right.distance);
  }

  /** Share of a small ring round a cell that is dry land. */
  landShare(cellX, cellZ) {
    if (!this.isBuildable(cellX, cellZ)) return 0;
    const radius = LAND_RING_METRES / this.tileSize;
    let dry = 0;
    for (let index = 0; index < 12; index += 1) {
      const angle = Math.PI * 2 * index / 12;
      if (this.isBuildable(cellX + Math.sin(angle) * radius, cellZ + Math.cos(angle) * radius)) dry += 1;
    }
    return dry / 12;
  }

  /** Nearest point on a ring search that satisfies `accept`, or null. */
  static ringSearch(origin, step, rings, accept) {
    for (let ring = 1; ring <= rings; ring += 1) {
      const samples = Math.max(8, ring * 8);
      let best = null;
      for (let index = 0; index < samples; index += 1) {
        const angle = Math.PI * 2 * index / samples;
        const cellX = origin.cellX + Math.sin(angle) * ring * step;
        const cellZ = origin.cellZ + Math.cos(angle) * ring * step;
        const score = accept(cellX, cellZ);
        if (score > 0 && (!best || score > best.score)) best = { cellX, cellZ, score };
      }
      if (best) return best;
    }
    return null;
  }

  /** The burg on solid ground, moved if its point is in water; null if no land is near. */
  onLand(settlement) {
    const solid = (cellX, cellZ) => {
      const share = this.landShare(cellX, cellZ);
      return share >= LAND_SHARE ? share : 0;
    };
    if (solid(settlement.cellX, settlement.cellZ)) return settlement;
    let origin = settlement;
    if (this.landSearchStepCells > 0 && !this.isBuildable(settlement.cellX, settlement.cellZ)) {
      const coarse = SettlementField.ringSearch(settlement, this.landSearchStepCells, COARSE_LAND_RINGS, (x, z) => (this.isBuildable(x, z) ? 1 : 0));
      if (!coarse) return null;
      origin = { cellX: coarse.cellX, cellZ: coarse.cellZ };
      if (solid(origin.cellX, origin.cellZ)) return { ...settlement, ...origin, shifted: true };
    }
    const fineStep = 16 / this.tileSize;
    const fine = SettlementField.ringSearch(origin, fineStep, Math.floor(FINE_LAND_SHIFT_METRES / 16), solid);
    return fine ? { ...settlement, cellX: fine.cellX, cellZ: fine.cellZ, shifted: true } : null;
  }

  /** What a plan is told of the roads: themselves, or only their bearings where they are not graded. */
  roadsOf(settlement) {
    const { radius, reach } = settlementProfile(settlement);
    const tracks = this.tracksNear(settlement.cellX, settlement.cellZ, reach / this.tileSize);
    if (tracks) return { roads: roadsInPlan(tracks, settlement, this.tileSize) };
    return { routeBearings: routeBearings(this.routes, settlement, radius * 1.15 / this.tileSize) };
  }

  ensurePlan(entry) {
    if (entry.plan !== undefined) { this.planCache.retain(entry); return entry; }
    if (this.requirePreparedPlans) throw Object.assign(new Error('Settlement plan preparation required.'), {
      code: 'settlement_plan_required', settlementId: entry.settlement.id,
    });
    if (typeof window !== 'undefined') PerfCounters.inc('settlementMainThreadPlansGenerated');
    const { settlement } = entry;
    const toCell = (x, z) => [settlement.cellX + x / this.tileSize, settlement.cellZ + z / this.tileSize];
    entry.plan = planSettlement({
      settlement,
      worldSeed: this.worldSeed,
      architectureGrammar: this.architectureGrammar,
      tileSize: this.tileSize,
      ...this.roadsOf(settlement),
      sampleHeight: (x, z) => this.sampleGround(...toCell(x, z)),
      isBuildable: (x, z) => this.isBuildable(...toCell(x, z)),
    });
    entry.index = indexPlan(entry.plan);
    this.planCache.retain(entry);
    return entry;
  }

  /** Plan-space position of a cell within an entry. */
  local(entry, cellX, cellZ) {
    return [(cellX - entry.settlement.cellX) * this.tileSize, (cellZ - entry.settlement.cellZ) * this.tileSize];
  }

  candidates(cellX, cellZ) {
    const bucket = this.entriesAt(cellX, cellZ);
    if (!bucket) return [];
    return bucket.filter((entry) => Math.hypot(cellX - entry.settlement.cellX, cellZ - entry.settlement.cellZ) <= entry.reachCells);
  }

  /** 1 on a street, square, walk or footprint; 0 elsewhere. */
  cover(cellX, cellZ) {
    for (const entry of this.candidates(cellX, cellZ)) {
      const { index } = this.ensurePlan(entry);
      const [x, z] = this.local(entry, cellX, cellZ);
      for (const square of index.squares) {
        if (Math.hypot(x - square.x, z - square.z) <= square.radius + SQUARE_PAVED_MARGIN) return 1;
      }
      for (const item of index.grid.near(x, z, 0)) {
        if (item.street) {
          if (item.distance(x, z) <= item.halfWidth) return 1;
        } else if (rectContains(item.box, x, z, FOOTPRINT_CLEAR)) {
          return 1;
        }
      }
    }
    return 0;
  }

  /** 0..1: how far a cell lies in ground a town keeps, farms and all; it fades out just inside its reach. Plans nothing. */
  settledShare(cellX, cellZ) {
    let share = 0;
    for (const { settlement, reachCells } of this.candidates(cellX, cellZ)) {
      const inside = (reachCells - Math.hypot(cellX - settlement.cellX, cellZ - settlement.cellZ)) * this.tileSize;
      share = Math.max(share, Math.min(1, inside / DRAINED_EDGE_METRES));
    }
    return share;
  }

  /** Whether a town has something standing or growing on a cell that is neither its road nor its house. */
  occupied(cellX, cellZ) {
    // Asked cell by cell, so a fence thinner than a cell still counts.
    const margin = Math.min(STANDING_REACH, this.tileSize * Math.SQRT1_2);
    for (const entry of this.candidates(cellX, cellZ)) {
      const { index } = this.ensurePlan(entry);
      const [x, z] = this.local(entry, cellX, cellZ);
      if (index.standing.near(x, z, 0).some(({ box }) => rectContains(box, x, z, margin))) return true;
    }
    return false;
  }

  /** Blend `height` toward the pad of any footprint at or near this vertex. */
  grade(cellX, cellZ, height) {
    let result = height;
    for (const entry of this.candidates(cellX, cellZ)) {
      const { index } = this.ensurePlan(entry);
      const [x, z] = this.local(entry, cellX, cellZ);
      result = gradeSettlementIndex(index, x, z, result);
    }
    return result;
  }
}
