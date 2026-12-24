import { authoredProps } from './authoredProps.generated.js';
import { buildingEntry } from './SettlementBuildingCatalog.js';
import { rect } from './SettlementGeometry.js';

/**
 * Where a town's authored props stand (SettlementAuthoredKinds): haystacks and a
 * cart in the yards of barns and farmhouses, firewood stacked against the side
 * wall of a home, a smithy or a bakery, and a wharf from a port's shore out
 * into its water. The rows are `farms`, `woodpiles` and `wharves` of
 * config/authored-props.yaml.
 *
 * Every spot is asked of SettlementOccupancy and claimed before the next is
 * tried, so they never stand in a building, a street, a doorway or each other.
 * They are planned last, from their own random stream, so adding them moved
 * nothing a town already held.
 */

const { farms: FARMS, woodpiles: WOODPILES, wharves: WHARVES } = authoredProps.settlement;
const FARM_KINDS = new Set(['barn', 'farmhouse']);
const WOOD_KINDS = new Set(WOODPILES.kinds);
/** In a yard: clear of walls by a hand, of streets by a little more. */
const YARD = Object.freeze({ clearance: 0.5, streetClearance: 0.6 });

function placeAt(occupancy, props, kind, variant, x, z, yaw, options, extra = {}) {
  const [width, depth] = buildingEntry(kind, variant).footprint;
  const box = rect(x, z, width, depth, yaw);
  if (!occupancy.fits(box, options)) return false;
  occupancy.claim(box, { soft: true });
  props.push({ kind, variant, x, z, yaw, ...extra });
  return true;
}

/** A point `out` metres beyond a building's edge on the side `angle` turns to, in its own frame. */
function aroundBuilding(building, angle, out) {
  const local = [Math.sin(angle), Math.cos(angle)];
  // To the edge of its footprint along that direction, then out.
  const edge = Math.min(Math.abs(building.width / 2 / (local[0] || 1e-6)), Math.abs(building.depth / 2 / (local[1] || 1e-6)));
  const reach = edge + out;
  const sin = Math.sin(building.yaw), cos = Math.cos(building.yaw);
  const [lx, lz] = [local[0] * reach, local[1] * reach];
  return [building.x + cos * lx + sin * lz, building.z - sin * lx + cos * lz];
}

/** Tries spots round a building, from a seeded start, until one fits. */
function inYard(building, random, place) {
  const start = random() * Math.PI * 2;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    // Behind and beside the building first: its front faces the street.
    const angle = start + attempt * 2.39996;
    if (Math.cos(angle) > 0.7) continue;
    const [from, to] = FARMS.reach;
    const [x, z] = aroundBuilding(building, angle, from + random() * (to - from));
    if (place(x, z, building.yaw + angle + (random() - 0.5) * 0.6)) return true;
  }
  return false;
}

function farmYards({ buildings, occupancy, props, random }) {
  for (const building of buildings) {
    if (!FARM_KINDS.has(building.kind)) continue;
    for (let index = 0; index < FARMS.haystacks; index += 1) {
      if (random() >= FARMS.haystackShare) continue;
      const variant = Math.floor(random() * 2);
      inYard(building, random, (x, z, yaw) => placeAt(occupancy, props, 'haystack', variant, x, z, yaw, YARD));
    }
    if (random() < FARMS.cartShare) inYard(building, random, (x, z, yaw) => placeAt(occupancy, props, 'farmCart', 0, x, z, yaw, YARD));
  }
}

function woodpiles({ buildings, occupancy, props, random }) {
  for (const building of buildings) {
    if (!WOOD_KINDS.has(building.kind) || random() >= WOODPILES.share) continue;
    const [, depth] = buildingEntry('woodpile', 0).footprint;
    const side = random() < 0.5 ? -1 : 1;
    // Against a gable wall, toward the back: the logs' length along the wall.
    const sin = Math.sin(building.yaw), cos = Math.cos(building.yaw);
    const out = building.width / 2 + depth / 2 + 0.1;
    const along = -building.depth * 0.2;
    const x = building.x + cos * out * side + sin * along;
    const z = building.z - sin * out * side + cos * along;
    placeAt(occupancy, props, 'woodpile', 0, x, z, building.yaw + Math.PI / 2, { clearance: 0.05, streetClearance: 0.5 });
  }
}

/**
 * A port's wharves: along the quay bearing, and either side of it, from the last
 * dry ground out over the water, the deck a little above the shore.
 */
function wharves({ profile, occupancy, props, quayBearing, isBuildable, sampleHeight }) {
  if (quayBearing === null || quayBearing === undefined || !isBuildable) return;
  const count = Math.min(WHARVES.max, 1 + (profile.rank >= 2 ? 1 : 0));
  const [, length] = buildingEntry('wharf', 0).footprint;
  for (const turn of [0, 0.32, -0.32]) {
    if (props.filter(({ kind }) => kind === 'wharf').length >= count) return;
    const bearing = quayBearing + turn;
    const dir = [Math.sin(bearing), Math.cos(bearing)];
    let shore = null;
    for (let distance = 0; distance < profile.radius * 2; distance += 1) {
      if (isBuildable(dir[0] * distance, dir[1] * distance)) shore = distance;
      else if (shore !== null) break;
    }
    if (shore === null) continue;
    const middle = shore + length / 2 - WHARVES.landing;
    const [x, z] = [dir[0] * middle, dir[1] * middle];
    const shoreHeight = sampleHeight(dir[0] * shore, dir[1] * shore);
    // Its far end must stand in water: past the shore the ground falls away under it, not a
    // beach margin or a slope too steep to build on that happens to be dry.
    const end = shore + length - WHARVES.landing;
    // From a cliff its deck would hang over the water on piles that never reach it.
    const foot = Math.min(...[1, 2, 3, 4].map((step) => sampleHeight(dir[0] * (shore + step), dir[1] * (shore + step))));
    if (foot < shoreHeight - WHARVES.cliff) continue;
    let wet = false;
    for (let distance = shore + 1; distance <= end - 1; distance += 0.5) {
      const [px, pz] = [dir[0] * distance, dir[1] * distance];
      if (isBuildable(px, pz)) { wet = false; break; }
      if (sampleHeight(px, pz) <= shoreHeight - WHARVES.drop) wet = true;
    }
    if (!wet) continue;
    // The placement stands it on the ground under its middle less `sink`: put its deck at the shore instead.
    const sink = sampleHeight(x, z) - shoreHeight - WHARVES.freeboard + WHARVES.deck;
    placeAt(occupancy, props, 'wharf', 0, x, z, bearing,
      { clearance: 0.4, ignoreStreets: true, ground: false }, { sink });
  }
}

/**
 * @returns {object[]} props `{ kind, variant, x, z, yaw, sink? }` in plan space
 */
export function planYardProps({ profile, occupancy, buildings, random, quayBearing = null, isBuildable = null, sampleHeight = () => 0 }) {
  const props = [];
  wharves({ profile, occupancy, props, quayBearing, isBuildable, sampleHeight });
  farmYards({ buildings, occupancy, props, random });
  woodpiles({ buildings, occupancy, props, random });
  return props;
}
