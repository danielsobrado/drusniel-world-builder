import { districtKey } from './SettlementDistrictLod.js';
import { architecturePoolSuffix, generatedHouseArchitecture, poolKey } from '../SettlementBuildingCatalog.js';
import { isCraftedKind } from '../SettlementCraftedKinds.js';
import { PLANTING_KINDS } from '../SettlementPlanting.js';
import { drainJob } from '../SettlementArrayJobs.js';

/**
 * A settlement plan as things to draw: every building and prop with its pooled
 * mesh and its pose in canonical world space.
 *
 * Plans are laid out in plan space (see SettlementGeometry), where +z is cell
 * z; canonical world z is its negative. A footprint's front, (sin yaw, cos yaw)
 * in plan space, is therefore (sin yaw, −cos yaw) in the world — a turn of
 * π − yaw about the vertical. Pure data, no three.
 */

/** Kinds drawn only from close by: street furniture a far tier would never show. */
const SMALL_KINDS = new Set(['lantern', 'planter', 'shrine', 'signpost', 'bench', 'cart', 'barrels', 'fence', 'bollards', 'stall', 'well', 'haystack', 'woodpile', 'farmCart']);

/** Crafted, but seen as part of the wall they hang on or the gate they hold: they draw as far as it does. */
const FAR_KINDS = new Set(['gateBanner', 'wallButtress', 'wallShoring', 'wallRepair', 'wallSpout', 'crag', 'spur']);

export function isSmallKind(kind) {
  return SMALL_KINDS.has(kind) || (isCraftedKind(kind) && !FAR_KINDS.has(kind));
}

export function planToWorld(settlement, tileSize, x, z) {
  return { x: settlement.cellX * tileSize + x, z: -(settlement.cellZ * tileSize + z) };
}

/**
 * @param {object} settlement the burg (cellX, cellZ)
 * @param {object} plan its settlement plan
 * @param {number} tileSize metres per cell
 * @param {(x: number, z: number) => number} heightAt ground height at plan (x, z)
 * @param {(kind: string, x: number, z: number) => boolean} [grows] whether a wall plant (SettlementPlanting) grows at plan (x, z)
 * @returns {Array<{ key: string, kind: string, variant: number, small: boolean,
 *   x: number, y: number, z: number, rotationY: number, scale: number, seed: number }>}
 */
export function* settlementPlacementsJob(settlement, plan, tileSize, heightAt, grows = () => true) {
  const styleKey = plan.profile.style.key;
  const place = (item, index, y, small) => {
    const world = planToWorld(settlement, tileSize, item.x, item.z);
    const architecture = isCraftedKind(item.kind) ? null : generatedHouseArchitecture(item.kind, item.variant, item.grammar);
    return {
      // Stone and trim are pooled beside the workshop meshes, under the same style prefix.
      key: isCraftedKind(item.kind) ? `${styleKey}|${item.kind}|${item.variant}` : poolKey(styleKey, item.kind, item.variant) + architecturePoolSuffix(architecture),
      kind: item.kind,
      variant: item.variant,
      architecture,
      wealthTier: item.grammar?.wealthTier,
      districtKey: districtKey(item.x, item.z),
      small,
      x: world.x,
      y,
      z: world.z,
      rotationY: Math.PI - item.yaw,
      scale: item.scale ?? 1,
      // Stable per placement: it seeds the dither pattern of LOD fades.
      seed: ((Math.imul(settlement.id | 0, 9973) ^ Math.imul(index + 1, 0x9e3779b1)) >>> 8) / 16777216,
    };
  };
  const result = [];
  for (const [index, building] of plan.buildings.entries()) {
    result.push(place(building, index, building.pad, false));
    if (index % 16 === 15) yield;
  }
  for (const [index, prop] of plan.props.entries()) {
    if (PLANTING_KINDS.includes(prop.kind) && !grows(prop.kind, prop.x, prop.z)) continue;
    result.push(place(prop, plan.buildings.length + index, heightAt(prop.x, prop.z) - (prop.sink ?? 0), isSmallKind(prop.kind)));
    if (index % 16 === 15) yield;
  }
  return result;
}
export function settlementPlacements(...args) { return drainJob(settlementPlacementsJob(...args)); }
