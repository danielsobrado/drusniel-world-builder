import { CANOPY_HOME } from '../grown/canopyHomeForm.js';
import { ROOT_WORKSHOP } from '../grown/rootWorkshopForm.js';

/** Linear colours of the massing: foliage and bark, as the detailed mesh reads from a distance. */
const LEAF = [0.075, 0.14, 0.045], ROOF = [0.1, 0.16, 0.055], BARK = [0.19, 0.16, 0.12];
const SIDES = 7;

const { crown, deck, room, roof } = CANOPY_HOME, { half, eave, ridge } = ROOT_WORKSHOP;
/** Each grown kind as turned shapes: colour, and rings `[radius, height]` from the ground up, with the plot's `[width, depth]` stretch. */
const MASSING = Object.freeze({
  canopyHome: [
    { color: BARK, rings: [[1.7, -0.5], [1.2, 2.5], [1.1, crown.y - crown.rise]] },
    { color: BARK, rings: [[0.6, deck.y - 1], [deck.radius, deck.y], [room.radius, deck.y + 0.1], [room.radius, deck.y + room.wall]] },
    { color: ROOF, rings: [[roof.eaveRadius, roof.eaveY], [roof.topRadius, roof.topY]] },
    { color: LEAF, rings: [[crown.radius * 0.55, crown.y - crown.rise * 0.95], [crown.radius, crown.y - crown.rise * 0.3], [crown.radius * 0.82, crown.y + crown.rise * 0.45], [0.4, crown.y + crown.rise]] },
  ],
  rootWorkshop: [
    { color: BARK, stretch: [half.width, half.depth], rings: [[1.1, -0.5], [1.1, eave.back]] },
    { color: ROOF, stretch: [half.width, half.depth], rings: [[1.38, eave.back], [1, (eave.back + ridge.y) / 2], [0.3, ridge.y]] },
  ],
});

/** Emit a grown building's massing; false for any other kind. */
export const emitSkylineGrown = (building, vertex, indices) => emitTurned(MASSING[building.kind], building, vertex, indices);

/** Emit turned shapes where a building stands; false if there are none. */
export function emitTurned(shapes, building, vertex, indices) {
  if (!shapes) return false;
  const sin = Math.sin(building.yaw), cos = Math.cos(building.yaw);
  for (const { color, rings, stretch: [wide, deep] = [1, 1] } of shapes) {
    const ids = rings.map(([radius, y], level) => Array.from({ length: SIDES }, (_, side) => {
      const angle = Math.PI * 2 * side / SIDES, x = Math.sin(angle) * radius * wide, z = Math.cos(angle) * radius * deep;
      return vertex(building.x + cos * x + sin * z, building.pad + y, building.z - sin * x + cos * z, color, 0.8 + 0.3 * level / rings.length + 0.1 * Math.cos(angle));
    }));
    for (let level = 1; level < ids.length; level += 1) {
      for (let side = 0; side < SIDES; side += 1) {
        const next = (side + 1) % SIDES, [a, b, c, d] = [ids[level - 1][side], ids[level - 1][next], ids[level][next], ids[level][side]];
        // Plan space is mirrored by the world's z, which turns the winding.
        indices.push(a, c, b, a, d, c);
      }
    }
  }
  return true;
}
