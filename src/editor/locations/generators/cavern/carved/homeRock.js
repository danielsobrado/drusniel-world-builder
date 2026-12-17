import { column, slab } from '../../../gen/shapes.js';
import { deepestCut, styleOf } from './carveFacade.js';
import { VAULT, closeRound } from './roomPlan.js';

const P = (x, y, z) => ({ x, y, z });
/** Raw rock stays this far behind the deepest cut and behind a face's edge: about half a cell of the volume. */
const BEHIND = 0.45, EDGE = 0.35;
/** Room kept before a face, so that no neighbour's rock closes over it. */
const BEFORE = 1.2;
/** Metres before a door that its floor begins. */
const THRESHOLD = 0.9;
/** Raw rock calms down over this far from a home. */
const CALM = 1.2, WILD = 4.5;
const ROOF = 64;
/** A well is as wide as the flat of the vault it opens (roomPlan). */
const WELL_SHARE = VAULT.flat;

/** A block of a front's rock: `half` metres either way, from `low` to `high` up, from `near` to `far` into the cliff. */
function block({ at, yaw }, { half, low, high, near, far }) {
  const middle = (near + far) / 2;
  return slab(P(at.x - Math.sin(yaw) * middle, at.y + high, at.z - Math.cos(yaw) * middle),
    { halfLength: half, halfWidth: (far - near) / 2, thickness: high - low, yaw: -yaw });
}

/** Metres either way along its cliff that a front's rock reaches. */
const reachOf = ({ width, rock }) => Math.max(rock.wide, width / 2 + 0.2);

/**
 * Keeps walkers out of the very rock a front is cut from, and `off` metres off it; a home with a room is entered by its door.
 * @param {{ width: number, depth: number }} [door] the clear width of that door, and how deep it comes out
 */
export function blockFront(nav, home, door, off = 0.45) {
  const { at, yaw, rock, height, room } = home, sin = Math.sin(yaw), cos = Math.cos(yaw);
  const reach = reachOf(home) + off, near = -off, far = EDGE + rock.deep + off;
  const close = ([u0, u1], [d0, d1]) => {
    const u = (u0 + u1) / 2, d = (d0 + d1) / 2;
    nav.blockRect({ x: at.x + cos * u - sin * d, y: at.y, z: at.z - sin * u - cos * d }, (u1 - u0) / 2, (d1 - d0) / 2, height, -yaw);
  };
  if (room) {
    // Its floor, and the threshold it is reached over.
    const back = door.depth + room.deep, middle = (back - THRESHOLD) / 2;
    nav.addRect({ x: at.x - sin * middle, y: at.y, z: at.z - cos * middle }, room.half, (back + THRESHOLD) / 2, -yaw);
    closeRound(room, { door: door.width, depth: door.depth, reach, near, far }, close);
  }
  if (!room) close([-reach, reach], [near, far]);
}

/**
 * The rock each home is cut from, laid into the cavern before its walls are roughened. A front sits in a cliff that
 * comes forward to its edges and goes on over its brow; behind its openings the cliff is hollow as deep as they are cut.
 * @param {object} carving the city's style: how deep it cuts, how far its faces lean back
 */
export function raiseHomeRock(grid, homes, carving) {
  const hollowOf = (home) => deepestCut(styleOf(carving, home)) + BEHIND, hollow = deepestCut(carving) + BEHIND, fronts = homes.filter(({ type }) => type === 'front');
  for (const home of fronts) {
    const { height, rock } = home;
    grid.fill(block(home, { half: reachOf(home), low: -2, high: height + rock.over, near: EDGE, far: EDGE + rock.deep }), 0.5);
  }
  for (const home of fronts) {
    const room = block(home, { half: home.width / 2 - EDGE, low: 0, high: home.height - 0.2, near: -BEFORE, far: hollowOf(home) + home.height * carving.batter });
    grid.carve({ box: room.box, air: (x, y, z) => -room.solid(x, y, z) });
    if (!home.room) continue;
    const { half, deep, height, wells = [] } = home.room, open = (bounds) => {
      const inner = block(home, bounds);
      grid.carve({ box: inner.box, air: (x, y, z) => -inner.solid(x, y, z) });
    };
    open({ half: half + BEHIND, low: 0, high: height + BEHIND, near: 0, far: hollowOf(home) + deep + height * carving.batter });
    // Wells bring the daylight down through the rock over it.
    const face = deepestCut(styleOf(carving, home));
    for (const [from, to] of wells) open({ half: half * WELL_SHARE + BEHIND, low: height * 0.8, high: ROOF, near: face + from - BEHIND, far: face + to + BEHIND });
  }
  for (const { type, at, radius, height, top, drop, crowned } of homes) {
    if (type === 'front') continue;
    if (type === 'spire') {
      const head = radius * 0.8;
      grid.fill(column(P(at.x, at.y - 2, at.z), P(at.x, at.y + height - 0.3, at.z), radius - hollow, head - hollow), 0.3);
      if (crowned) continue;
      grid.fill(column(P(at.x, at.y + height + 0.5, at.z), P(at.x + radius * 0.25, at.y + height + radius * 2.1, at.z), head * 0.8, 0.25), 0.4);
    } else {
      grid.fill(column(P(at.x, at.y + height + top * 0.75, at.z), P(at.x, ROOF, at.z), top * 0.92, top * 2.1), 1);
      grid.fill(column(P(at.x, at.y, at.z), P(at.x, at.y + height + 1, at.z), radius - hollow, top - hollow), 0.3);
      grid.fill(column(P(at.x, at.y - drop, at.z), P(at.x, at.y - radius * 0.8, at.z), 0.2, radius * 0.95), 0.4);
    }
  }
}

/** How much of its roughness the rock keeps at a point: none on a home, all of it a few metres away. */
export function calmNear(homes) {
  const rooms = homes.filter(({ room }) => room).map(({ at, yaw, height, room: { half, deep } }) => (
    { x: at.x - Math.sin(yaw) * (deep / 2 + 1), z: at.z - Math.cos(yaw) * (deep / 2 + 1), reach: Math.max(half, deep / 2) + 1, low: at.y, high: at.y + height }));
  const bounds = homes.map(({ type, at, yaw, width, height, radius, top }) => (type === 'front'
    ? { x: at.x - Math.sin(yaw) * 0.6, z: at.z - Math.cos(yaw) * 0.6, reach: width / 2, low: at.y, high: at.y + height }
    : { x: at.x, z: at.z, reach: Math.max(radius, top ?? 0), low: at.y - 1, high: at.y + height + 1 })).concat(rooms);
  return (x, y, z) => {
    let calm = 1;
    for (const home of bounds) {
      const dx = Math.abs(x - home.x) - home.reach, dz = Math.abs(z - home.z) - home.reach;
      if (dx > WILD || dz > WILD) continue;
      const away = Math.max(dx, dz, home.low - y, y - home.high);
      if (away < WILD) calm = Math.min(calm, Math.max(0, (away - CALM) / (WILD - CALM)));
    }
    return calm;
  };
}
