import { createRandom } from '../../workshop/ProceduralRandom.js';
import { hashInts } from './hashInts.js';
import { LAIR, settlementProfile } from './SettlementProfile.js';

/** Lairs take ids of their own, clear of every burg of a map and every outpost, by kind. */
const FIRST_ID = Object.freeze({ den: 2_000_000, camp: 3_000_000 });
/** Id of the town in whose country a lair lies. */
export const townOfLair = ({ id, outpost }) => id - FIRST_ID[outpost];

const TAG = Object.freeze({ den: 0x0de7, camp: 0x0ca3 });
/** Places tried for one lair: the first that breaks no rule is taken, so that a world of towns is gone through quickly. */
const TRIES = 14;
/** Metres round a site that have to be dry, those that have to be fairly level, and most metres of fall across them. */
const DRY = Object.freeze({ den: 12, camp: 20 }), SITE = Object.freeze({ den: 7, camp: 13 }), MOST_FALL = Object.freeze({ den: 3, camp: 4 });
const ROUND = Object.freeze(Array.from({ length: 6 }, (_, index) => [Math.sin(Math.PI * index / 3), Math.cos(Math.PI * index / 3)]));
const BUCKET = 2048;

/** Places by where they are, so that a candidate is measured against its neighbours and not against the whole map. */
class Neighbours {
  #buckets = new Map();

  constructor(tileSize) { this.cells = BUCKET / tileSize; }

  #key(place, dx = 0, dz = 0) { return `${Math.floor(place.cellX / this.cells) + dx}:${Math.floor(place.cellZ / this.cells) + dz}`; }

  add(place) {
    const key = this.#key(place);
    if (!this.#buckets.has(key)) this.#buckets.set(key, []);
    this.#buckets.get(key).push(place);
  }

  * near(place) {
    for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) yield* this.#buckets.get(this.#key(place, dx, dz)) ?? [];
  }
}

/**
 * Caves of beasts and camps of outlaws in the country round the towns (`lairs` in config/region-peoples.yaml): each on dry
 * and fairly level ground, clear of roads, of every settlement and of the other lairs. The world's seed picks them, so
 * every player finds them in the same places.
 *
 * @param {object} world
 * @param {object[]} world.settlements towns and outposts, where they stand
 * @param {number} world.tileSize metres to a cell
 * @param {(cellX: number, cellZ: number) => number} world.sampleGround
 * @param {(cellX: number, cellZ: number) => boolean} world.isBuildable
 * @param {(cellX: number, cellZ: number, radiusCells: number) => ?object[]} world.tracksNear
 * @param {object} rules `LAIR_RULES`, by kind
 * @returns {object[]} settlements of their own: `outpost` is 'den' or 'camp'
 */
export function placeLairs({ settlements, worldSeed, tileSize, sampleGround, isBuildable, tracksNear }, rules) {
  const metres = (a, b) => Math.hypot(a.cellX - b.cellX, a.cellZ - b.cellZ) * tileSize;
  const taken = new Neighbours(tileSize), lairs = [], reaches = new Map(settlements.map((settlement) => [settlement, settlementProfile(settlement).reach]));
  for (const settlement of settlements) taken.add(settlement);
  const towns = settlements.filter(({ outpost }) => !outpost);

  for (const [kind, { perTown, distance: [least, most], apart, roads }] of Object.entries(rules)) {
    const { reach } = LAIR[kind];
    const free = (site) => {
      for (const other of taken.near(site)) if (metres(site, other) < (reaches.has(other) ? reaches.get(other) + reach + least : apart)) return false;
      const at = ([x, z], radius) => [site.cellX + x * radius / tileSize, site.cellZ + z * radius / tileSize], middle = [site.cellX, site.cellZ];
      if (![middle, ...ROUND.map((way) => at(way, DRY[kind]))].every((spot) => isBuildable(...spot))) return false;
      const ground = [middle, ...ROUND.map((way) => at(way, SITE[kind]))].map((spot) => sampleGround(...spot));
      if (!(Math.max(...ground) - Math.min(...ground) <= MOST_FALL[kind])) return false;
      return !tracksNear(site.cellX, site.cellZ, (reach + roads) / tileSize)?.length;
    };
    for (const town of towns) {
      const random = createRandom(hashInts(worldSeed, town.id, TAG[kind]));
      if (random() >= perTown) continue;
      const from = reaches.get(town) + reach + least;
      for (let index = 0; index < TRIES; index += 1) {
        const bearing = random() * Math.PI * 2, out = from + random() * (most - least);
        const site = { cellX: town.cellX + Math.sin(bearing) * out / tileSize, cellZ: town.cellZ + Math.cos(bearing) * out / tileSize };
        if (!free(site)) continue;
        const { walls: _walls, citadel: _citadel, capital: _capital, port: _port, temple: _temple, plaza: _plaza, ...country } = town;
        const lair = { ...country, ...site, id: FIRST_ID[kind] + town.id, name: '', population: 0, outpost: kind };
        taken.add(lair);
        lairs.push(lair);
        break;
      }
    }
  }
  return lairs;
}
