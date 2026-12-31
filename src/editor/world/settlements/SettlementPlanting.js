import { CUSTOM_TILE_ID_START } from '../../AzgaarBiomeCatalog.js';
import { poolKey } from './SettlementBuildingCatalog.js';
import { rect } from './SettlementGeometry.js';
import { SETTLEMENT_WALL_SPOTS } from './SettlementWallSpots.generated.js';
import { TOWN_PLANTING } from './TownPlanting.generated.js';

/**
 * Plants that grow against buildings, by the spawn rules of config/town-planting.yaml.
 *
 * The rules name kinds of building and biomes, never a place, and run over whatever a plan has built: a town, an outpost
 * or a ruin of any map. A building's walls stand anywhere inside its plot, behind stairs and chimneys, so a plant takes one
 * of the spots that were measured on its mesh. SettlementOccupancy answers for the rest: no door, window, path or street
 * loses its room. Planned last, from a stream of its own, so nothing else moves. Pure data.
 */
const PLANTS = Object.entries(TOWN_PLANTING.plants);

/** The kinds of prop that these rules make. */
export const PLANTING_KINDS = Object.freeze(PLANTS.map(([kind]) => kind));

/** Whether a plant grows in a biome: a standard one by its terrain id, one that a map brings of its own by its class of land. */
export function growsIn(kind, { tileId, land }) {
  const { biomes, lands } = TOWN_PLANTING.plants[kind];
  return biomes.includes(tileId) || (tileId >= CUSTOM_TILE_ID_START && lands.includes(land));
}

/** A spot of a building's wall in plan space, `out` metres before the wall, facing away from it. */
function before(building, [x, z, nx, nz], out) {
  const localX = x + nx * out, localZ = z + nz * out, sin = Math.sin(building.yaw), cos = Math.cos(building.yaw);
  return { x: building.x + cos * localX + sin * localZ, z: building.z - sin * localX + cos * localZ, yaw: building.yaw + Math.atan2(nx, nz) };
}

/** The spots of a building in a random order, the same for the same stream. */
function shuffled(spots, random) {
  return spots.map(spot => [random(), spot]).sort(([a], [b]) => a - b).map(([, spot]) => spot);
}

/** The variant drawn, or the highest that a wall clear up to `top` has room for; -1 where there is none. */
function climbing(sizes, top, random) {
  let variant = Math.floor(random() * sizes.length);
  while (variant >= 0 && sizes[variant][1] > top - TOWN_PLANTING.vine.belowTop) variant -= 1;
  return variant;
}

/** The plant at one spot as a prop, its ground claimed, or null where the rules or the town's other things forbid it. */
function plantAt(occupancy, building, wall, [kind, { form, sizes }], random) {
  const climbs = form === 'vine', variant = climbs ? climbing(sizes, wall[4], random) : Math.floor(random() * sizes.length);
  if (variant < 0) return null;
  const [width, height] = sizes[variant], depth = climbs ? TOWN_PLANTING.vine.depth : width, spot = before(building, wall, depth / 2);
  const box = rect(spot.x, spot.z, width, depth, spot.yaw), own = rect(building.x, building.z, building.width, building.depth, building.yaw);
  if (occupancy.shuts(box, null, height)) return null;
  if (!occupancy.fits(box, { clearance: TOWN_PLANTING.clearance, streetClearance: TOWN_PLANTING.streetClearance, ignoreFootprint: own })) return null;
  occupancy.claim(box, { soft: true, top: height });
  // A vine's mesh climbs its own z = 0, which has to be the wall; a bush stands on its middle, turned at will.
  return { kind, variant, ...(climbs ? before(building, wall, 0) : { ...spot, yaw: random() * Math.PI * 2 }) };
}

/** @returns {object[]} props `{ kind, variant, x, z, yaw }` in plan space */
export function planPlanting({ styleKey, buildings, occupancy, random }) {
  const props = [];
  for (const building of buildings) {
    const spots = SETTLEMENT_WALL_SPOTS[poolKey(styleKey, building.kind, building.variant)];
    if (!spots) continue;
    for (const plant of PLANTS) {
      const [, { buildings: kinds, share, most }] = plant;
      if (!kinds.includes(building.kind) || random() >= share) continue;
      let left = 1 + Math.floor(random() * most);
      for (const wall of shuffled(spots, random)) {
        if (left === 0) break;
        const prop = plantAt(occupancy, building, wall, plant, random);
        if (prop) { props.push(prop); left -= 1; }
      }
    }
  }
  return props;
}
