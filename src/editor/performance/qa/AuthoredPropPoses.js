import { yawBetween } from './SettlementVisualLabPoses.js';
import { houseShell } from '../../world/settlements/view/SettlementInteriorGeometry.js';
import { planRoom } from '../../world/settlements/view/interior/RoomPlan.js';

/**
 * Camera poses for the scenes the authored props stand in
 * (docs/guides/assets/authored-props-placement-2026-12-24.md): one room of each furnished
 * kind, a home's woodpile from its street, a farmyard and a harbour's wharf.
 * Resolved from the town's own plan, so the same world gives the same shots.
 * Pure: the capture script (scripts/capture-authored-props.mjs) asks for them
 * through `__worldVisualQa.authoredPropPoses`.
 */

/** Furnished rooms, each by what its plan must hold to be worth the shot. */
const ROOMS = Object.freeze([
  ['interior-home', ['house', 'townhouse', 'farmhouse'], ['wardrobe', 'bed']],
  ['interior-study', ['house', 'townhouse'], ['bookcase', 'writing']],
  ['interior-tavern', ['tavern'], ['counter', 'wares']],
  ['interior-chapel', ['chapel'], ['altar', 'book']],
  ['interior-shop', ['shop', 'bakery'], ['counter']],
  ['interior-smithy', ['smithy'], ['anvil', 'torch']],
]);

const toCanonical = (settlement, tileSize, [px, pz]) => ({ x: settlement.cellX * tileSize + px, z: -(settlement.cellZ * tileSize + pz) });

/** A point in a footprint's own frame (x across, z toward the front) as a plan point. */
function local(box, lx, lz) {
  const sin = Math.sin(box.yaw), cos = Math.cos(box.yaw);
  return [box.x + cos * lx + sin * lz, box.z - sin * lx + cos * lz];
}

function look(meta, id, from, to, extra) {
  return { ...meta, id, x: from.x, z: from.z, yaw: yawBetween(from.x, from.z, to.x, to.z), ...extra };
}

/** Standing in the doorway, a step inside, looking at the back wall. */
function roomPose(meta, settlement, tileSize, building) {
  const shell = houseShell(building);
  const doorX = (shell.doorLeft + shell.doorRight) / 2;
  const from = toCanonical(settlement, tileSize, local(building, doorX, shell.inner - 0.9));
  const to = toCanonical(settlement, tileSize, local(building, (shell.x0 + shell.x1) / 2, shell.back));
  return { from, to };
}

/**
 * @returns {Record<string, object>} poses by id, `{ id, x, z, yaw, pitch, mode, heightAboveGround, fov }`;
 *   a scene the town lacks is left out
 */
export function resolveAuthoredPropPoses({ settlement, plan, tileSize }) {
  const meta = { burgId: Number(settlement.id), burgName: settlement.name ?? plan.name ?? `burg-${settlement.id}` };
  const poses = {};
  const inside = { pitch: -0.12, mode: 'fly', heightAboveGround: 1.55, fov: 70 };
  for (const [id, kinds, needs] of ROOMS) {
    const building = plan.buildings.find((candidate) => {
      if (!kinds.includes(candidate.kind) || !candidate.door) return false;
      const shell = houseShell(candidate);
      if (!shell) return false;
      const types = new Set(planRoom(candidate, shell).pieces.map(({ type }) => type));
      return needs.every((type) => types.has(type));
    });
    if (!building) continue;
    const { from, to } = roomPose(meta, settlement, tileSize, building);
    poses[id] = look(meta, id, from, to, { ...inside, building: { kind: building.kind, x: building.x, z: building.z } });
  }
  const outside = (id, prop, distance, height, pitch) => {
    const back = local(prop, 0, -distance);
    const from = toCanonical(settlement, tileSize, back);
    const to = toCanonical(settlement, tileSize, [prop.x, prop.z]);
    poses[id] = look(meta, id, from, to, { pitch, mode: height > 2 ? 'fly' : 'player', heightAboveGround: height, fov: 60 });
  };
  const first = (kind) => plan.props.find((prop) => prop.kind === kind);
  const farm = first('haystack') ?? first('farmCart');
  if (farm) outside('farmyard', farm, 9, 2.4, -0.12);
  const woodpile = first('woodpile');
  if (woodpile) outside('woodpile-street', woodpile, 5, 1.7, -0.05);
  const wharf = first('wharf');
  if (wharf) {
    // From the shore beside it, along it out to sea, then from above the water.
    outside('harbour-wharf', { ...wharf, yaw: wharf.yaw + 0.5 }, 10, 1.7, -0.04);
    outside('harbour-overview', { ...wharf, yaw: wharf.yaw + Math.PI * 0.75 }, 22, 12, -0.4);
  }
  return poses;
}
