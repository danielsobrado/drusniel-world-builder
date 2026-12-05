import { buildDeck, buildStairs } from './HouseDetails.js';
import { beamBetween, boxFacades, facadeBeam } from './HouseFacade.js';
import { storeyRoot } from './HouseStoreys.js';

/**
 * External stairs and balconies for a storeyed house: blueprint features any
 * realm's houses may carry (`recipe.outerFeatures`), built from the house kit's own
 * timber beams, stair flights and plank decks. Both stand on real floor levels —
 * a balcony on the first upper storey's floor, a stair's landing at the same
 * height — and each comes with the door it serves, so they read as used.
 */

const RISER = 0.2;
const TREAD = 0.27;
const LANDING = 1.15;
const STAIR_WIDTH = 1.0;
/** Centre of the flight off the side wall it climbs. */
export const STAIR_OFFSET = 0.62;
const BALCONY_OUT = 0.95;
const BALCONY_RAIL = 1.0;

/** Which features a house carries, given how many storeys it has. */
export function wantedFeatures(recipe, storeys) {
  const wanted = new Set(recipe.outerFeatures ?? []);
  return { balcony: storeys > 1 && wanted.has('balcony'), stair: storeys > 1 && wanted.has('stair') };
}

/** The flight's layout along one side wall of the ground storey (house-local z). */
export function stairLayout(ground, side) {
  const { x0, x1, z0, z1, y1: floor } = ground.box;
  const steps = Math.max(8, Math.round(floor / RISER));
  const landing = [z0 + 0.1, z0 + 0.1 + LANDING];
  return {
    side,
    floor,
    steps,
    x: side === 'right' ? x1 + STAIR_OFFSET : x0 - STAIR_OFFSET,
    landing,
    // The foot may run past the front corner; the catalog footprint allows for it.
    foot: Math.min(landing[1] + steps * TREAD, z1 + 1.2),
    doorZ: (landing[0] + landing[1]) / 2,
  };
}

/** Facade-centred u of house-local z on a side wall (left runs −z → +z, right +z → −z). */
export function sideCenterX(box, side, z) {
  const zc = (box.z0 + box.z1) / 2;
  return side === 'right' ? zc - z : z - zc;
}

/** A hand rail on posts between two facade points at deck height `y`. */
function rail(kit, facade, [u0, d0], [u1, d1], y, posts) {
  for (let index = 0; index <= posts; index += 1) {
    const t = index / posts;
    const u = u0 + (u1 - u0) * t;
    const d = d0 + (d1 - d0) * t;
    kit.add('wood', facadeBeam(facade, [u, y, d], [u, y + BALCONY_RAIL, d], 0.07, { proud: 0.07 }));
  }
  kit.add('wood', facadeBeam(facade, [u0, y + BALCONY_RAIL, d0], [u1, y + BALCONY_RAIL, d1], 0.09, { proud: 0.11 }));
  kit.add('wood', facadeBeam(facade, [u0, y + 0.12, d0], [u1, y + 0.12, d1], 0.07, { proud: 0.08 }));
}

/** A timber balcony on the front of `storey`, at its floor, in front of the door at `centerX`. */
export function buildBalcony(kit, storey, centerX, width) {
  const facade = boxFacades(storey.box).front;
  const y = storey.box.y0;
  const u0 = facade.length / 2 + centerX - width / 2;
  const u1 = u0 + width;
  kit.within(storeyRoot(storey), () => {
    // Cantilevered joists, each braced back to the wall below.
    for (const u of [u0 + 0.12, (u0 + u1) / 2, u1 - 0.12]) {
      kit.add('wood', facadeBeam(facade, [u, y - 0.12, -0.15], [u, y - 0.12, BALCONY_OUT], 0.16, { proud: 0.14 }));
      kit.add('wood', facadeBeam(facade, [u, y - 0.95, 0.02], [u, y - 0.2, BALCONY_OUT * 0.8], 0.12, { proud: 0.12 }));
    }
    for (let d = 0.05; d < BALCONY_OUT; d += 0.3) {
      kit.add('wood', facadeBeam(facade, [u0, y + 0.01, d + 0.14], [u1, y + 0.01, d + 0.14], 0.06, { proud: 0.28 }));
    }
    const posts = Math.max(3, Math.round(width / 0.32));
    rail(kit, facade, [u0, BALCONY_OUT - 0.05], [u1, BALCONY_OUT - 0.05], y, posts);
    rail(kit, facade, [u0, 0.05], [u0, BALCONY_OUT - 0.05], y, 3);
    rail(kit, facade, [u1, 0.05], [u1, BALCONY_OUT - 0.05], y, 3);
  });
}

/**
 * An outside flight up a side wall to a first-floor door: stone where the
 * ground floor is stone, otherwise timber with a hand rail and a plank landing.
 */
export function buildOuterStair(kit, ground, layout) {
  const { x, floor, steps, landing, foot } = layout;
  const stone = ground.wall === 'stone';
  kit.within(storeyRoot(ground), () => {
    buildStairs(kit, [x, 0, foot], [x, floor, landing[1]], { width: STAIR_WIDTH, steps, material: stone ? 'stone' : 'wood' });
    if (stone) {
      kit.stone({ width: STAIR_WIDTH, height: floor + 0.3, depth: LANDING, position: [x, (floor - 0.3) / 2, (landing[0] + landing[1]) / 2] },
        { category: 'ashlar', heightRatio: 0.5 });
      return;
    }
    const half = STAIR_WIDTH / 2;
    buildDeck(kit, { x0: x - half, x1: x + half, z0: landing[0], z1: landing[1], y: floor });
    // Rail on the open edge: posts up the flight, a sloped rail, then round the landing.
    const outer = x + (layout.side === 'right' ? half : -half);
    const at = (z, y) => [outer, y, z];
    for (let index = 0; index <= 3; index += 1) {
      const t = index / 3;
      const z = foot + (landing[1] - foot) * t;
      kit.add('wood', beamBetween(at(z, floor * t), at(z, floor * t + BALCONY_RAIL), 0.07));
    }
    kit.add('wood', beamBetween(at(foot, BALCONY_RAIL), at(landing[1], floor + BALCONY_RAIL), 0.09, { depth: 0.11 }));
    kit.add('wood', beamBetween(at(landing[0], floor), at(landing[0], floor + BALCONY_RAIL), 0.07));
    kit.add('wood', beamBetween(at(landing[1], floor + BALCONY_RAIL), at(landing[0], floor + BALCONY_RAIL), 0.09, { depth: 0.11 }));
  });
}
