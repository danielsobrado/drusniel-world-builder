import { GROWN } from '../grown/GrownKinds.js';
import { LAIRS } from '../lairs/LairKinds.js';
import { RUINS } from '../ruins/RuinKinds.js';

/**
 * Buildings that are not the workshop's: each has one form, from which the settlement view draws its mesh
 * (formBuilding) and the collision provider takes its solids. Grown ones are Elenoria's, ruins Umbra'kor's, and lairs those of beasts and outlaws.
 * Pure data, safe in terrain workers.
 */
const FORMED = Object.freeze({ ...GROWN, ...RUINS, ...LAIRS });

export const FORMED_KINDS = Object.freeze(Object.keys(FORMED));

export const isFormedKind = (kind) => Object.hasOwn(FORMED, kind);

/** The catalog entries of a formed kind, one a variant: entered at its `door`, if it has one, its smoke leaving at its `flue`. */
export function formedEntries(kind) {
  const { form: formOf, variants } = FORMED[kind];
  return Object.freeze(Array.from({ length: variants }, (_, form) => {
    const { footprint, height, entrance, hearth } = formOf(form);
    return Object.freeze({ archetype: 'formed', variant: kind, form, width: footprint[0], depth: footprint[1], height, footprint,
      ...(hearth ? { flue: Object.freeze({ x: -hearth.x, y: hearth.flue, z: hearth.z }) } : {}),
      // The mesh's +x is the footprint's −x once placed (SettlementPlacements).
      ...(entrance ? { door: Object.freeze({ id: null, x: -entrance.x, z: entrance.z, face: entrance.z, width: entrance.width, height: entrance.height, room: null, ceiling: null }) } : {}) });
  }));
}

const SOLIDS = new Map();

/**
 * What stands solid in a formed building, in its footprint's frame: boxes `{ x, z, y, width, depth, height, yaw, walkable }`,
 * `y` the metres from its pad to the box's foot.
 */
export function formedSolids(kind, variant = 0) {
  const { variants, solids } = FORMED[kind], form = variant % variants, key = `${kind}|${form}`;
  if (!SOLIDS.has(key)) {
    SOLIDS.set(key, Object.freeze(solids(form).map(({ x, yaw = 0, walkable = false, ...box }) => Object.freeze({ ...box, x: -x, yaw: -yaw, walkable }))));
  }
  return SOLIDS.get(key);
}
