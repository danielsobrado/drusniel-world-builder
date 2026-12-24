import { chamber, column, hall, plateau, slab, tunnel } from '../../gen/shapes.js';
import { fbm3 } from '../../gen/noise.js';
import { calmNear, raiseHomeRock } from './carved/homeRock.js';
import { turnedPoint } from './TurnedBuilder.js';

const P = (x, y, z) => ({ x, y, z });
/** Height of the lake bed, and so of every pier's foot. */
export const LAKE = -16;
/** How far from its middle the rock of a market's pillar keeps walkers. */
export const PILLAR_REACH = 13.2;
const ALONG_Z = Math.PI / 2;

/** Each district's shelf: metres either way along it and across it, rock below, and whether its length runs along Z when unturned. */
export const SHELVES = Object.freeze({
  homes: { halfWidth: 10, thickness: 36, alongZ: true },
  compound: { halfWidth: 10, thickness: 24, alongZ: true },
  beds: { halfWidth: 10, thickness: 14, alongZ: false },
});

/** The room cut over a district, so that no part of its shelf runs on into the rock. */
export const alcoveOver = ({ role, at, yaw, halfLength }) => ({
  at, halfLength: halfLength + 3, halfWidth: SHELVES[role].halfWidth + 3.5, height: 15, yaw: (SHELVES[role].alongZ ? ALONG_Z : 0) - yaw,
});

/** The void, then what the rock left standing in it: the city's places, natural pillars, stalactites. */
export function shapeRock(b, plan, { stalactites, carving }, homes) {
  const { gate, ledge, market, districts, perches } = plan;
  for (const { at, rx, ry, rz, smooth } of plan.voids) b.grid.carve(chamber(at, { rx, ry, rz, floorY: LAKE }), smooth);
  for (const { at, halfLength, halfWidth, height, yaw } of plan.alcoves) b.grid.carve(hall(at, { halfLength, halfWidth, height, vaultRise: 5, yaw }), 4);
  for (const { from, to, halfWidth, height } of plan.headroom) b.grid.carve(tunnel(from, to, { halfWidth, height, arch: 0.3 }), 3);
  b.passage(gate, P(0, gate.y, -14), { width: 5.5, height: 5.5, arch: 0.5 });

  b.grid.fill(plateau(ledge.at, ledge.radius, 40), 2);
  b.grid.fill(plateau(market.at, market.radius, 30), 2.5);
  for (const { role, at, halfLength, yaw } of districts) {
    const { halfWidth, thickness, alongZ } = SHELVES[role];
    b.grid.fill(slab(at, { halfLength, halfWidth, thickness, yaw: (alongZ ? ALONG_Z : 0) - yaw }), 2);
  }
  for (const { at, half } of perches) b.grid.fill(slab(at, { halfLength: half, halfWidth: 6.5, thickness: 6, yaw: ALONG_Z }), 2);
  for (const { foot, head, footRadius, headRadius } of plan.pillars) b.grid.fill(column(foot, head, footRadius, headRadius), 3);

  const { at: centre } = market;
  for (let index = 0; index < stalactites; index += 1) {
    const x = b.range(-50, 50), z = b.range(-120, -24);
    if (b.grid.sample(x, 34, z) < 1) continue;
    const roof = b.probe(x, 34, z, 1, 34);
    if (roof === null) continue;
    const length = b.range(2, 9);
    b.grid.fill(column(P(x, roof + 2, z), P(x + b.range(-0.4, 0.4), roof - length, z), b.range(0.9, 2), 0.25), 1);
  }
  for (let index = 0; index < 14; index += 1) {
    const angle = b.range(0, Math.PI * 2), reach = b.range(26, 46);
    const x = Math.cos(angle) * reach, z = centre.z + Math.sin(angle) * reach;
    b.grid.fill(column(P(x, LAKE - 1, z), P(x, LAKE + b.range(2, 7), z), b.range(1, 2.2), 0.3), 1);
  }
  raiseHomeRock(b.grid, homes, carving);
  // The ways stay open wherever the rock of a home closes round them.
  for (const { from, to, width } of plan.roads) b.grid.carve(tunnel(from, to, { halfWidth: width / 2 + 0.5, height: 5, arch: 0.4 }));
  const ampAt = calmNear(homes);
  b.grid.roughen({ amp: 1.5, scale: 0.075, seed: b.seed, octaves: 3, floorAmp: 0.06, ampAt });
  b.grid.roughen({ amp: 0.4, scale: 0.3, seed: b.seed + 7, octaves: 2, floorAmp: 0.1, ampAt });
}

/** The way on from the fungus beds into the deep, as offsets from the beds before they are turned. */
export const DEEP = Object.freeze({ from: [-22, 0, -2], to: [-48, -2, -16], gate: [-33, -0.9, -8] });

export function carveDeep(b, { at, yaw }) {
  b.passage(turnedPoint(at, yaw, DEEP.from), turnedPoint(at, yaw, DEEP.to), { width: 4.2, height: 4.6, arch: 0.6 });
}

const smooth01 = (t) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};

/** Crystal seams in the walls, damp rock by the water, and flagged floors where people walk. */
export function classifyRock(b) {
  return (p, n, mask) => {
    const seam = fbm3(p.x * 0.05, p.y * 0.05, p.z * 0.05, b.seed + 41, 3);
    const edgeWarp = (fbm3(p.x * 0.22, p.y * 0.22, p.z * 0.22, b.seed + 83, 2) - 0.5) * 0.55;
    // Crystal seams run in the walls and roof, feathering out smoothly onto horizontal walkways.
    const wallKeep = 1 - smooth01((n.y - 0.25) / 0.45);
    mask[0] = Math.max(0, seam - 0.64) * 3 * wallKeep;
    mask[1] = Math.min(1, Math.max(0, (LAKE + 7 - p.y + edgeWarp * 1.4) / 6));
    mask[2] = 0;
    // Where people walk, the floor is cut and flagged, feathering softly into raw basalt cliff rims.
    const floor = n.y > 0.45 ? b.nav.surfaceAt(p.x, p.z, p.y + 0.6) : null;
    const heightFit = floor !== null ? 1 - smooth01((Math.abs(floor - p.y) - 0.35 + edgeWarp * 0.4) / 0.95) : 0;
    const flatFit = smooth01((n.y - 0.52) / 0.32);
    mask[3] = heightFit * flatFit;
    return 0;
  };
}
