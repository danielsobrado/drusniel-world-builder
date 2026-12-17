import { FaceLedger } from '../../architecture/FaceLedger.js';
import { OPENING_RULES } from '../../architecture/OpeningRules.generated.js';
import { boxFacades } from './HouseFacade.js';
import { SIDES, storeyHostId } from './HouseStoreys.js';

/** How far a window may move along its wall to get out from behind something, metres. */
const REACH = 2.4;
/** Something must stand at least this far out of a wall to shut an opening in it: less is trim. */
const PROUD = 0.05;

/** A box as it is seen on a facade: `[u0, v0, u1, v1]` from the facade's middle and foot, and how near and far out it stands. */
function onFacade({ origin: [ox, oz], direction: [dx, dz], normal: [nx, nz], length, y0 }, box) {
  const corners = [[box.x0, box.z0], [box.x1, box.z0], [box.x0, box.z1], [box.x1, box.z1]];
  const along = corners.map(([x, z]) => (x - ox) * dx + (z - oz) * dz - length / 2), out = corners.map(([x, z]) => (x - ox) * nx + (z - oz) * nz);
  return { box: [Math.min(...along), box.y0 - y0, Math.max(...along), box.y1 - y0], near: Math.min(...out), far: Math.max(...out) };
}

/** What stands straight before a facade, within the room an opening of `kind` needs. */
const before = (facade, masses, kind) => masses.map(mass => onFacade(facade, mass))
  .filter(({ near, far }) => far > PROUD && near < OPENING_RULES[kind].ahead);

const asPlaced = ({ centerX, bottom, width, springHeight, radius, door }) => ({ kind: door ? 'door' : 'window', u: centerX, v: bottom, width, height: springHeight + radius });

/**
 * Moves every window out from behind what stands before its wall — a wing, a chimney — to the nearest free stretch of
 * the same wall, and leaves it out where there is none. Openings with nothing before them stay exactly where they are.
 */
export function clearOpenings(storeys, openings, masses) {
  const solids = [...storeys.map(({ box }) => box), ...masses], walls = new Map();
  for (const storey of storeys) {
    const facades = boxFacades(storey.box);
    for (const side of SIDES) walls.set(storeyHostId(storey, side), { facade: facades[side], own: storey.box });
  }
  return openings.flatMap((opening) => {
    const wall = walls.get(opening.hostId);
    if (!wall || opening.door) return [opening];
    const { facade, own } = wall, ledger = new FaceLedger({ width: facade.length, height: facade.y1 - facade.y0 });
    for (const { box } of before(facade, solids.filter(solid => solid !== own), 'window')) ledger.build({ box });
    const asked = asPlaced(opening);
    if (ledger.solids.every(solid => !FaceLedger.meets(solid, asked))) return [opening];
    for (const other of openings) if (other !== opening && other.hostId === opening.hostId) ledger.openings.push(asPlaced(other));
    const made = ledger.cut(asked, { reach: REACH });
    return made ? [Object.freeze({ ...opening, centerX: made.u, surfaceX: made.u, bottom: made.v, width: made.width, springHeight: Math.max(0.3, made.height - made.width / 2), radius: made.width / 2 })] : [];
  });
}
