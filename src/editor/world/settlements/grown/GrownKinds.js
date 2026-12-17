import { CANOPY_HOME, canopyHomeSolids } from './canopyHomeForm.js';
import { ROOT_WORKSHOP, rootWorkshopSolids } from './rootWorkshopForm.js';

/**
 * Buildings a canopy people grows instead of building. The settlement view draws them from their form
 * (growBuilding) and the collision provider takes their solids from the same numbers.
 * Pure data, safe in terrain workers.
 */
const GROWN = Object.freeze({
  canopyHome: Object.freeze({ form: CANOPY_HOME, solids: canopyHomeSolids }),
  rootWorkshop: Object.freeze({ form: ROOT_WORKSHOP, solids: rootWorkshopSolids }),
});

export const GROWN_KINDS = Object.freeze(Object.keys(GROWN));

export const isGrownKind = (kind) => Object.hasOwn(GROWN, kind);

/** The catalog entry of a grown kind: one variant, entered at its `door`, its smoke leaving at its `flue`. */
export function grownEntry(kind) {
  const { footprint, height, entrance, hearth } = GROWN[kind].form;
  return Object.freeze({ archetype: 'grown', variant: kind, width: footprint[0], depth: footprint[1], height, footprint,
    ...(hearth ? { flue: Object.freeze({ x: -hearth.x, y: hearth.flue, z: hearth.z }) } : {}),
    // The mesh's +x is the footprint's −x once placed (SettlementPlacements).
    door: Object.freeze({ id: null, x: -entrance.x, z: entrance.z, face: entrance.z, width: entrance.width, height: entrance.height, room: null, ceiling: null }) });
}

const SOLIDS = new Map();

/**
 * What stands solid in a grown building, in its footprint's frame: boxes `{ x, z, y, width, depth, height, yaw, walkable }`,
 * `y` the metres from its pad to the box's foot.
 */
export function grownSolids(kind) {
  if (!SOLIDS.has(kind)) {
    SOLIDS.set(kind, Object.freeze(GROWN[kind].solids().map(({ x, yaw = 0, walkable = false, ...box }) => Object.freeze({ ...box, x: -x, yaw: -yaw, walkable }))));
  }
  return SOLIDS.get(kind);
}
