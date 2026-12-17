import { REGION_BUILDINGS } from '../../../worldIdentity/RegionBuildings.generated.js';
import { hashInts } from './hashInts.js';
import { OUTPOST, settlementProfile } from './SettlementProfile.js';

/** Outposts take ids of their own, clear of every burg of a map. */
const FIRST_ID = 1_000_000;
const TAG = Object.freeze({ turn: 0x0b7a, order: 0x0b7b, kept: 0x0b7c });
const BEARINGS = 12, DISTANCES = 3;
/** Metres round a site whose ground has to be dry and fairly level, and out to where it should look down. */
const SITE = 14, VIEW = 70;
/** Most metres of fall across a site, and least it has to stand over the country round it. */
const MOST_FALL = 4.5, LEAST_RISE = 1;

const ring = (count, radius) => Array.from({ length: count }, (_, index) => [Math.sin(Math.PI * 2 * index / count) * radius, Math.cos(Math.PI * 2 * index / count) * radius]);
const NEAR = Object.freeze([[0, 0], ...ring(8, SITE)]), FAR = Object.freeze(ring(8, VIEW));
const share = (...seed) => hashInts(...seed) / 0x100000000;

/**
 * Lone ruins and kept towers of a people that lives below the ground: what it left above (`outposts` in
 * config/region-peoples.yaml). Each stands on a rise some way from one of its towns, on dry ground clear of roads,
 * of every settlement and of the others. The world's seed picks them, so every player finds them in the same places.
 *
 * @param {object} world
 * @param {object[]} world.settlements the towns, where they stand
 * @param {number} world.tileSize metres to a cell
 * @param {(cellX: number, cellZ: number) => number} world.sampleGround
 * @param {(cellX: number, cellZ: number) => boolean} world.isBuildable
 * @param {(cellX: number, cellZ: number, radiusCells: number) => ?object[]} world.tracksNear
 * @returns {object[]} settlements of their own: `outpost` is 'tower' or 'ruin'
 */
export function placeOutposts({ settlements, worldSeed, tileSize, sampleGround, isBuildable, tracksNear }) {
  const towns = settlements.map((settlement) => ({ settlement, profile: settlementProfile(settlement) })), placed = [];
  const parents = towns.filter(({ profile }) => profile.gatePost && REGION_BUILDINGS[profile.identity.loreRealm].outposts)
    .sort((a, b) => hashInts(worldSeed, a.settlement.id, TAG.order) - hashInts(worldSeed, b.settlement.id, TAG.order));
  const wanted = new Map();
  for (const { settlement: town, profile } of parents) {
    const realm = profile.identity.loreRealm, rules = REGION_BUILDINGS[realm].outposts;
    const most = Math.round(parents.filter(({ profile: other }) => other.identity.loreRealm === realm).length * rules.perTown);
    if ((wanted.get(realm) ?? 0) >= most) continue;
    const site = siteNear(town, { rules, towns, placed, worldSeed, tileSize, sampleGround, isBuildable, tracksNear });
    if (!site) continue;
    const index = wanted.get(realm) ?? 0;
    wanted.set(realm, index + 1);
    // Every so many is kept, the first by the seed: a share, not a chance, so a region never goes without.
    const every = Math.max(1, Math.round(1 / rules.kept)), first = Math.floor(share(worldSeed, TAG.kept) * every);
    const { walls: _walls, citadel: _citadel, capital: _capital, port: _port, temple: _temple, plaza: _plaza, ...people } = town;
    placed.push({ ...people, ...site, id: FIRST_ID + town.id, name: '', population: 0, outpost: index % every === first ? 'tower' : 'ruin' });
  }
  return placed;
}

/** The best site within reach of a town, or null: of those that break no rule, the one highest over the country round it. */
function siteNear(town, { rules, towns, placed, worldSeed, tileSize, sampleGround, isBuildable, tracksNear }) {
  const [least, most] = rules.distance, turn = share(worldSeed, town.id, TAG.turn) * Math.PI * 2;
  const metres = (a, b) => Math.hypot(a.cellX - b.cellX, a.cellZ - b.cellZ) * tileSize;
  let best = null;
  for (let index = 0; index < BEARINGS * DISTANCES; index += 1) {
    const bearing = turn + Math.PI * 2 * index / BEARINGS, distance = least + (most - least) * (Math.floor(index / BEARINGS) + 0.5) / DISTANCES;
    const site = { cellX: town.cellX + Math.sin(bearing) * distance / tileSize, cellZ: town.cellZ + Math.cos(bearing) * distance / tileSize };
    const at = ([x, z]) => [site.cellX + x / tileSize, site.cellZ + z / tileSize];
    if (placed.some((other) => metres(site, other) < rules.apart)) continue;
    if (towns.some(({ settlement, profile }) => metres(site, settlement) < (profile.gatePost ? least * 0.999 : profile.reach + OUTPOST.reach))) continue;
    if (!NEAR.every((spot) => isBuildable(...at(spot)))) continue;
    if (tracksNear(site.cellX, site.cellZ, (OUTPOST.reach + rules.roads) / tileSize)?.length) continue;
    const ground = NEAR.map((spot) => sampleGround(...at(spot)));
    if (Math.max(...ground) - Math.min(...ground) > MOST_FALL) continue;
    const rise = ground[0] - FAR.reduce((sum, spot) => sum + sampleGround(...at(spot)), 0) / FAR.length;
    if (rise >= LEAST_RISE && rise > (best?.rise ?? 0)) best = { site, rise };
  }
  return best?.site ?? null;
}
