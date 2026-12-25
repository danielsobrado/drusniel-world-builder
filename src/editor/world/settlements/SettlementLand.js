import { settlementProfile } from './SettlementProfile.js';

/**
 * Coastal burgs often sit in the sea on the coarse terrain atlas, whose pixels
 * are kilometres wide on a planet-scale world. Such a burg is moved to the
 * nearest dry land: first in atlas-pixel steps (as the minimap snaps markers),
 * then refined locally until its centre stands on solid ground.
 */
const COARSE_LAND_RINGS = 4;
const FINE_LAND_SHIFT_METRES = 320;
const FINE_STEP_METRES = 16;
const LAND_RING_METRES = 22;
const LAND_SHARE = 0.75;

/** A burg with no land that near is looked for out to here, in these steps. */
const FAR_LAND_METRES = 5000;
const FAR_STEP_METRES = 128;
/** So far from its point it is no shore town any more: this share of the ground it covers has to be dry and no mountainside. */
const FAR_ROOM_SHARE = 0.6;
/** Most metres the ground may rise or fall from the town's centre, for each metre out. */
const MOST_SLOPE = 0.35;
const ROOM_RINGS = Object.freeze([1 / 3, 2 / 3, 1]);
const ROOM_BEARINGS = 12;

/** Nearest point on a ring search that satisfies `accept`, or null: the best-scoring one of the first ring that has any. */
function ringSearch(origin, step, rings, accept) {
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

/** Puts the burgs of a map on solid ground. */
export class SettlementLand {
  /**
   * @param {object} world
   * @param {number} world.tileSize metres to a cell
   * @param {(cellX: number, cellZ: number) => boolean} world.isBuildable
   * @param {(cellX: number, cellZ: number) => number} world.sampleGround
   * @param {number} world.landSearchStepCells cells to an atlas pixel; 0 for a map that needs no search
   */
  constructor({ tileSize, isBuildable, sampleGround, landSearchStepCells }) {
    Object.assign(this, { tileSize, isBuildable, sampleGround, landSearchStepCells });
  }

  /**
   * The burgs that have land, in the order given. Those with land close by are placed first, so that one
   * brought from farther off never takes their ground.
   */
  place(settlements) {
    const placed = settlements.map((settlement) => this.#nearby(settlement));
    if (!(this.landSearchStepCells > 0)) return placed.filter(Boolean);
    const taken = placed.filter(Boolean).map((settlement) => this.#ground(settlement));
    settlements.forEach((settlement, index) => {
      if (placed[index]) return;
      placed[index] = this.#farther(settlement, taken);
      if (placed[index]) taken.push(this.#ground(placed[index]));
    });
    return placed.filter(Boolean);
  }

  #ground({ cellX, cellZ, ...rest }) {
    return { cellX, cellZ, reach: settlementProfile(rest).reach };
  }

  /** Share of the points round a cell, `radius` metres off, that `accept` takes: dry land, unless it asks for more. */
  #shareRound(cellX, cellZ, radius, accept = this.isBuildable) {
    const cells = radius / this.tileSize;
    let taken = 0;
    for (let index = 0; index < ROOM_BEARINGS; index += 1) {
      const angle = Math.PI * 2 * index / ROOM_BEARINGS;
      if (accept(cellX + Math.sin(angle) * cells, cellZ + Math.cos(angle) * cells)) taken += 1;
    }
    return taken / ROOM_BEARINGS;
  }

  /** The dry share of a small ring round a cell, or 0 where a town's centre could not stand. */
  #solid(cellX, cellZ) {
    if (!this.isBuildable(cellX, cellZ)) return 0;
    const share = this.#shareRound(cellX, cellZ, LAND_RING_METRES);
    return share >= LAND_SHARE ? share : 0;
  }

  /** The burg on solid ground, moved if its point is in water; null if no land is near. */
  #nearby(settlement) {
    if (this.#solid(settlement.cellX, settlement.cellZ)) return settlement;
    let origin = settlement;
    if (this.landSearchStepCells > 0 && !this.isBuildable(settlement.cellX, settlement.cellZ)) {
      const coarse = ringSearch(settlement, this.landSearchStepCells, COARSE_LAND_RINGS, (x, z) => (this.isBuildable(x, z) ? 1 : 0));
      if (!coarse) return null;
      origin = coarse;
      if (this.#solid(origin.cellX, origin.cellZ)) return this.#moved(settlement, origin);
    }
    const fine = ringSearch(origin, FINE_STEP_METRES / this.tileSize, Math.floor(FINE_LAND_SHIFT_METRES / FINE_STEP_METRES), (x, z) => this.#solid(x, z));
    return fine && this.#moved(settlement, fine);
  }

  /** Share of the ground within `radius` metres of a cell that a town centred there could build on. */
  #room(cellX, cellZ, radius) {
    const centre = this.sampleGround(cellX, cellZ);
    return ROOM_RINGS.reduce((sum, ring) => {
      const out = radius * ring;
      return sum + this.#shareRound(cellX, cellZ, out, (x, z) => this.isBuildable(x, z)
        && Math.abs(this.sampleGround(x, z) - centre) <= out * MOST_SLOPE);
    }, 0) / ROOM_RINGS.length;
  }

  /** The burg on the nearest ground that has room for it and that no other town uses, or null. */
  #farther(settlement, taken) {
    const { radius, reach } = settlementProfile(settlement);
    const free = (x, z) => taken.every((other) => Math.hypot(x - other.cellX, z - other.cellZ) * this.tileSize >= reach + other.reach);
    const site = ringSearch(settlement, FAR_STEP_METRES / this.tileSize, Math.floor(FAR_LAND_METRES / FAR_STEP_METRES), (x, z) => {
      if (!this.#solid(x, z)) return 0;
      if (!free(x, z)) return 0;
      const share = this.#room(x, z, radius);
      return share >= FAR_ROOM_SHARE ? share : 0;
    });
    return site && this.#moved(settlement, site);
  }

  #moved(settlement, { cellX, cellZ }) {
    return { ...settlement, cellX, cellZ, shifted: true };
  }
}
