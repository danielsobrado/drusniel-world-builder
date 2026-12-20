import { bowlFlame } from './HearthFire.js';

/**
 * The pieces RoomFurnishingPlan adds, drawn plainly where the furnishings pack
 * is not loaded (a worker bake without it, a test): the room keeps its shape and
 * its light either way. Wood is a tint over the town's timber set, iron plain.
 */

const OAK = [0.5, 0.34, 0.21];
const DARK_OAK = [0.34, 0.22, 0.13];
const IRON = [0.1, 0.1, 0.11];
const PARCHMENT = [0.7, 0.63, 0.48];
const CLAY = [0.5, 0.33, 0.2];
const BINDINGS = [[0.3, 0.12, 0.08], [0.16, 0.2, 0.13], [0.2, 0.15, 0.1]];

/** The box a tall piece takes against its wall: `[x0, x1, z0, z1]` from its solid. */
const footprint = (p) => p.solid;

export const FURNISHING_FALLBACKS = Object.freeze({
  wardrobe(b, p, floor) {
    const [x0, x1, z0, z1, height] = footprint(p);
    b.use('wood');
    b.box(x0, x1, z0, z1, floor + 0.08, floor + height - 0.06, OAK);
    b.box(x0 - 0.02, x1 + 0.02, z0 - 0.02, z1 + 0.02, floor + height - 0.06, floor + height, DARK_OAK);
    b.box(x0, x1, z0, z1, floor, floor + 0.08, DARK_OAK);
  },
  bookcase(b, p, floor) {
    const [x0, x1, z0, z1, height] = footprint(p);
    b.use('wood');
    // The back board and the two sides, then a board every 0.42 m with a row of spines on it.
    const [fx, fz] = p.facing;
    const back = fx ? [fx > 0 ? x0 : x1 - 0.03, fx > 0 ? x0 + 0.03 : x1, z0, z1] : [x0, x1, fz > 0 ? z0 : z1 - 0.03, fz > 0 ? z0 + 0.03 : z1];
    b.box(...back, floor, floor + height, DARK_OAK);
    for (let y = 0.06; y < height; y += 0.42) {
      b.box(x0, x1, z0, z1, floor + y - 0.03, floor + y, OAK);
      if (y + 0.3 > height) continue;
      b.use('plain');
      b.box(fx ? x0 + 0.06 : x0 + 0.06, fx ? x1 - 0.06 : x1 - 0.06, fx ? z0 + 0.06 : z0 + 0.12, fx ? z1 - 0.06 : z1 - 0.12, floor + y, floor + y + 0.26,
        BINDINGS[Math.floor(y * 7) % BINDINGS.length]);
      b.use('wood');
    }
  },
  writing(b, p, floor) {
    const y = floor + p.y;
    b.use('plain');
    b.box(p.x - 0.2, p.x + 0.2, p.z - 0.14, p.z + 0.14, y, y + 0.03, PARCHMENT);
  },
  book(b, p, floor) {
    const y = floor + p.y;
    b.use('plain');
    b.box(p.x - 0.22, p.x + 0.22, p.z - 0.16, p.z + 0.16, y, y + 0.05, BINDINGS[0]);
    b.box(p.x - 0.2, p.x + 0.2, p.z - 0.14, p.z + 0.14, y + 0.05, y + 0.07, PARCHMENT);
  },
  wares(b, p, floor) {
    const y = floor + p.y;
    b.use('plain');
    for (let index = 0; index < p.count; index += 1) {
      const t = (index + 0.5) / p.count - 0.5;
      const [x, z] = p.along === 'z' ? [p.x, p.z + t * p.length] : [p.x + t * p.length, p.z];
      b.prism(x, z, 0.08, y, y + 0.22, CLAY, { sides: 8 });
    }
  },
  brazier(b, p, floor) {
    b.use('plain');
    b.prism(p.x, p.z, 0.05, floor, floor + 0.75, IRON, { sides: 6 });
    b.prism(p.x, p.z, 0.32, floor + 0.75, floor + 0.85, IRON, { sides: 10 });
    bowlFlame(b, p.x, floor + 0.82, p.z, 0.32);
  },
  torch(b, p, floor) {
    b.use('plain');
    b.prism(p.x, p.z, 0.14, floor, floor + 0.04, IRON, { sides: 6 });
    b.prism(p.x, p.z, 0.03, floor + 0.04, floor + 1.6, IRON, { sides: 6 });
    b.prism(p.x, p.z, 0.11, floor + 1.6, floor + 1.72, IRON, { sides: 8 });
    bowlFlame(b, p.x, floor + 1.7, p.z, 0.16);
  },
});
