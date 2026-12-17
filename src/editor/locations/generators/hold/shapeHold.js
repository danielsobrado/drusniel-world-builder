import { fbm3 } from '../../gen/noise.js';
import { calmNear, raiseHomeRock } from '../cavern/carved/homeRock.js';
import { depthIn } from './holdGeometry.js';

const smooth01 = (t) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};
/** How steeply the mountain climbs away from the lip of the cut, how far it does, and how uneven it is, metres. */
const SLOPE = 0.75, CLIMB = 15, UNEVEN = 5;
/** Metres over the topmost homes from which the cliff is as the mountain left it. */
const WILD_FROM = 8;

/** Cuts the hold out of the mountain: its stepped walls, its open top, and the rock its homes are carved from. */
export function shapeHold(b, { walls, levels, rim, homes }, { carving }, bounds) {
  const top = levels.at(-1), everywhere = { min: bounds.min, max: bounds.max };
  b.grid.carve({
    box: everywhere,
    air(x, y, z) {
      let air = -Infinity;
      for (const { y: floor, back } of levels) if (y > floor - 2) air = Math.max(air, Math.min(y - floor, depthIn(walls, back, x, z)));
      return air;
    },
  });
  b.grid.carve({
    box: { min: { ...bounds.min, y: rim - UNEVEN }, max: bounds.max },
    air: (x, y, z) => y - rim - Math.min(CLIMB, Math.max(0, -depthIn(walls, top.back, x, z)) * SLOPE) - (fbm3(x * 0.07, 0, z * 0.07, b.seed + 3, 3) - 0.5) * 2 * UNEVEN,
  });
  raiseHomeRock(b.grid, homes, carving);
  const calm = calmNear(homes), wild = (y) => smooth01((y - top.y - WILD_FROM) / 5), lip = (y) => smooth01((rim - 2 - y) / 3);
  b.grid.fracture({ amp: 1.3, cell: 3.6, stretchY: 1.5, seed: b.seed + 11, floorAmp: 0, ampAt: (x, y, z) => calm(x, y, z) * (0.2 + 0.8 * wild(y)) * (0.45 + 0.55 * lip(y)) });
  b.grid.roughen({ amp: 0.5, scale: 0.28, seed: b.seed + 7, octaves: 2, floorAmp: 0.05, ampAt: (x, y, z) => calm(x, y, z) * (0.4 + 0.6 * wild(y)) });
}

/** Flagged floors where people walk, damp at the foot of the walls, raw rock everywhere else. */
export function classifyHold(b) {
  return (p, n, mask) => {
    const warp = fbm3(p.x * 0.22, p.y * 0.22, p.z * 0.22, b.seed + 83, 2) - 0.5;
    const floor = n.y > 0.45 ? b.nav.surfaceAt(p.x, p.z, p.y + 0.6) : null;
    mask[1] = smooth01(0.5 - p.y * 0.4 + warp) * (n.y > 0.6 ? 0.25 : 0.8);
    mask[3] = floor === null ? 0 : (1 - smooth01((Math.abs(floor - p.y) - 0.35 + warp * 0.3) / 0.95)) * smooth01((n.y - 0.52) / 0.32);
    return 0;
  };
}
