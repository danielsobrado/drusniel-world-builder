import { Vector3 } from 'three';

/** The four ways the walls of a house face, as outward normals. */
export const WALL_SIDES = Object.freeze([[0, 1], [0, -1], [1, 0], [-1, 0]]);

/**
 * How far out a house reaches on one side, over a grid of the wall: for each cell the nearest and the farthest
 * surface that the given sets of meshes show there. A cell that one of them leaves open is NaN in `near`.
 *
 * @param {{ geometry: object, matrix?: object }[][]} designs the shapes that one house can take
 */
export function wallRelief(designs, [nx, nz], { halfWidth, height, cell }) {
  const columns = Math.ceil(halfWidth * 2 / cell), rows = Math.ceil(height / cell);
  const near = new Float32Array(columns * rows).fill(Infinity), far = new Float32Array(columns * rows).fill(-Infinity);
  const corners = [new Vector3(), new Vector3(), new Vector3()];
  for (const parts of designs) {
    const face = new Float32Array(columns * rows).fill(-Infinity);
    for (const { geometry, matrix } of parts) {
      const position = geometry.getAttribute('position'), index = geometry.getIndex(), count = index?.count ?? position.count;
      for (let at = 0; at < count; at += 3) {
        const points = corners.map((corner, turn) => {
          corner.fromBufferAttribute(position, index ? index.getX(at + turn) : at + turn);
          if (matrix) corner.applyMatrix4(matrix);
          return [(corner.x * nz - corner.z * nx + halfWidth) / cell - 0.5, corner.y / cell - 0.5, corner.x * nx + corner.z * nz];
        });
        coverTriangle(points, columns, rows, face);
      }
    }
    face.forEach((out, i) => {
      near[i] = out === -Infinity ? NaN : Math.min(near[i], out);
      far[i] = Math.max(far[i], out);
    });
  }
  return { near, far, columns, rows, cell, halfWidth };
}

function coverTriangle([[ax, ay, ad], [bx, by, bd], [cx, cy, cd]], columns, rows, face) {
  const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
  if (Math.abs(area) < 1e-9) return;
  const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), right = Math.min(columns - 1, Math.floor(Math.max(ax, bx, cx)));
  const low = Math.max(0, Math.ceil(Math.min(ay, by, cy))), high = Math.min(rows - 1, Math.floor(Math.max(ay, by, cy)));
  for (let y = low; y <= high; y += 1) {
    for (let x = left; x <= right; x += 1) {
      const b = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / area, c = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area;
      if (b < -1e-6 || c < -1e-6 || b + c > 1 + 1e-6) continue;
      const out = ad + (bd - ad) * b + (cd - ad) * c, at = y * columns + x;
      if (out > face[at]) face[at] = out;
    }
  }
}

/**
 * How high the wall is flat over `width` metres from the grid's column `first`, and where its face is on average.
 * `relief` is the most by which its stones may stand out of one another.
 */
function flatTop({ near, far, columns, rows, cell }, first, width, relief) {
  let low = Infinity, high = -Infinity, top = 0, sum = 0;
  const across = Math.round(width / cell), clear = () => ({ top, face: sum / Math.max(1, across * Math.round(top / cell - 1)) });
  for (let row = 1; row < rows; row += 1) {
    let reach = 0;
    for (let column = first; column < first + across; column += 1) {
      const at = row * columns + column;
      if (Number.isNaN(near[at])) return clear();
      low = Math.min(low, near[at]);
      if (far[at] - low > relief || Math.max(high, far[at]) - low > relief) return clear();
      high = Math.max(high, far[at]);
      reach += (near[at] + far[at]) / 2;
    }
    sum += reach;
    top = (row + 1) * cell;
  }
  return clear();
}

/**
 * Stretches of clear flat wall from the ground up, `apart` metres from one another, the highest first.
 *
 * @returns {[number, number, number, number, number][]} x, z at the wall's face, its outward normal, and how high it is clear
 */
export function clearSpots(designs, { halfWidth, height, cell, width, relief, lowest, apart, most }) {
  const spots = WALL_SIDES.flatMap(([nx, nz]) => {
    const wall = wallRelief(designs, [nx, nz], { halfWidth, height, cell }), found = [];
    for (let first = 0; first + width / cell <= wall.columns; first += 1) {
      const { top, face } = flatTop(wall, first, width, relief);
      if (top < lowest) continue;
      const along = first * cell + width / 2 - halfWidth;
      found.push([nz * along + nx * face, -nx * along + nz * face, nx, nz, top]);
    }
    return found;
  }).sort((a, b) => b[4] - a[4]);
  const kept = [];
  for (const spot of spots) {
    if (kept.length === most) break;
    if (kept.every(other => Math.hypot(other[0] - spot[0], other[1] - spot[1]) >= apart)) kept.push(spot);
  }
  return kept.map(spot => spot.map(value => Math.round(value * 100) / 100 + 0));
}
