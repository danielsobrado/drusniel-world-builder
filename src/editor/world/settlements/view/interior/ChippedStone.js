/**
 * A dressed stone with worn, chipped arrises, for an InteriorBuilder: a box
 * whose every corner is cut back by its own amount (now and then a broken
 * corner), its arrises rounded by their normals, so its edges catch the room's
 * baked light as worn curves, and two stones laid edge to edge meet in a dark
 * V joint with stone behind it.
 *
 * Every stone is the same on every visit: its chips and its patch of texture
 * come from where it stands.
 */

/** A stable number in [0, 1) for a spot and a salt. */
const hash = (x, y, z, salt) => {
  const value = Math.sin(x * 127.1 + y * 269.5 + z * 311.7 + salt * 74.7) * 43758.5453;
  return value - Math.floor(value);
};

const OTHER = [[1, 2], [0, 2], [0, 1]];

/**
 * A stone from (x0, bottom, z0) to (x1, top, z1) in the builder's frame, in its
 * current material. `chip` is the typical depth of the worn arris, in metres.
 */
export function chippedStone(b, x0, x1, z0, z1, bottom, top, color, { chip = 0.022, underside = false, density = 0.9 } = {}) {
  const min = [x0, bottom, z0];
  const max = [x1, top, z1];
  const size = [x1 - x0, top - bottom, z1 - z0];
  // Never more than a little under half the thinnest side, so faces never cross.
  const limit = Math.min(...size) * 0.45;
  // Each corner (index bits: x, y, z) cut back by its own depth.
  const cut = [];
  for (let corner = 0; corner < 8; corner += 1) {
    const roll = hash(x0 + x1, bottom + top, z0 + z1, corner);
    cut.push(Math.min(limit, chip * (0.45 + roll) * (roll > 0.85 ? 1.8 : 1)));
  }
  const sign = (corner, axis) => ((corner >> axis) & 1 ? 1 : -1);
  // Where corner `corner` stands on the face across `axis`: moved in along the other two.
  const at = (corner, axis) => {
    const point = [0, 0, 0];
    for (let a = 0; a < 3; a += 1) {
      const outer = (corner >> a) & 1 ? max[a] : min[a];
      point[a] = a === axis ? outer : outer - sign(corner, a) * cut[corner];
    }
    return point;
  };
  const cornerOf = (bits) => bits[0] | (bits[1] << 1) | (bits[2] << 2);
  const offset = [hash(x0, bottom, z0, 9) * 4, hash(x1, top, z1, 11) * 4];
  for (let axis = 0; axis < 3; axis += 1) {
    const [u, v] = OTHER[axis];
    for (const side of [0, 1]) {
      if (axis === 1 && side === 0 && !underside) continue;
      const n = [0, 0, 0];
      n[axis] = side ? 1 : -1;
      const face = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([su, sv]) => {
        const bits = [0, 0, 0];
        bits[axis] = side; bits[u] = su; bits[v] = sv;
        return at(cornerOf(bits), axis);
      });
      b.quad(face[0], face[1], face[2], face[3], n, color, density, offset);
    }
  }
  // The twelve worn arrises, each between two faces, along the third axis.
  for (let along = 0; along < 3; along += 1) {
    const [p, q] = OTHER[along];
    for (const sp of [0, 1]) {
      for (const sq of [0, 1]) {
        const bits = (end) => { const value = [0, 0, 0]; value[p] = sp; value[q] = sq; value[along] = end; return cornerOf(value); };
        // Each side of the arris takes its face's normal: the wear rounds over rather than facets.
        const [np, nq] = [[0, 0, 0], [0, 0, 0]];
        np[p] = sp ? 1 : -1; nq[q] = sq ? 1 : -1;
        b.smoothFace([at(bits(0), p), at(bits(1), p), at(bits(1), q), at(bits(0), q)], [np, np, nq, nq], color, density, offset);
      }
    }
  }
  for (let corner = 0; corner < 8; corner += 1) {
    const faces = [0, 1, 2].map((axis) => { const n = [0, 0, 0]; n[axis] = sign(corner, axis); return n; });
    b.smoothFace([at(corner, 0), at(corner, 1), at(corner, 2)], faces, color, density, offset);
  }
}
