import { skylineHouseProfile } from './SettlementSkylineArchitecture.js';

const WALL_BASE_SINK = 0.5;

/** Emit low-poly faces in the workshop frame, preserving outward winding. */
export function emitSkylineHouse(building, style, colors, vertex, indices) {
  const profile = skylineHouseProfile(building, style);
  if (!profile) return false;
  const { axis, form, width, depth, wallHeight, rise, hipRun } = profile;
  const halfA = (axis === 'x' ? width : depth) / 2;
  const halfC = (axis === 'x' ? depth : width) / 2;
  const cos = Math.cos(building.yaw), sin = Math.sin(building.yaw);
  const wall = colors.walls(building);
  const point = (a, y, c) => axis === 'x' ? [a, y, c] : [-c, y, a];
  const emit = (points, color, shade, expected) => {
    const [p, q, r] = points;
    const u = q.map((v, i) => v - p[i]), v = r.map((x, i) => x - p[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (Math.hypot(...n) < 1e-8) return;
    const order = n.reduce((sum, x, i) => sum + x * expected[i], 0) < 0 ? [...points].reverse() : points;
    const ids = order.map(([x, y, z]) => vertex(building.x - cos * x + sin * z, building.pad + y,
      building.z + sin * x + cos * z, color, shade));
    for (let i = 1; i < ids.length - 1; i++) indices.push(ids[0], ids[i], ids[i + 1]);
  };
  const face = (points, color, shade, direction) => emit(points.map(p => point(...p)), color, shade, point(...direction));
  const corners = [[-halfA, -halfC], [halfA, -halfC], [halfA, halfC], [-halfA, halfC]];
  const top = c => wallHeight + (form === 'shed' ? (c + halfC) / (2 * halfC) * rise : 0);
  const roofCorner = corners.map(([a, c]) => [a, top(c), c]);
  for (let side = 0; side < 4; side++) {
    const [a, c] = corners[side], [b, d] = corners[(side + 1) % 4];
    const direction = [a + b, 0, c + d];
    const shade = side % 2 ? 1 : 0.89;
    const base = -WALL_BASE_SINK;
    if (profile.timberUpper) {
      const split = profile.groundHeight;
      face([[a, base, c], [b, base, d], [b, split, d], [a, split, c]], wall, shade, direction);
      face([[a, split, c], [b, split, d], [b, top(d), d], [a, top(c), c]], colors.wood ?? wall, shade, direction);
    } else face([[a, base, c], [b, base, d], roofCorner[(side + 1) % 4], roofCorner[side]], wall, shade, direction);
  }
  const [p0, p1, p2, p3] = roofCorner;
  if (form === 'shed') face(roofCorner, colors.roof, 1, [0, 1, 0]);
  else {
    const r0 = [-halfA + hipRun, wallHeight + rise, 0];
    const r1 = [halfA - hipRun, wallHeight + rise, 0];
    // Split the two sloping faces to handle a pyramidal hip without degenerate quads.
    const roofSide = (a, b, c, d, shade) => {
      face([a, b, c], colors.roof, shade, [0, 1, 0]);
      face([a, c, d], colors.roof, shade, [0, 1, 0]);
    };
    roofSide(p0, p1, r1, r0, 0.94);
    roofSide(p2, p3, r0, r1, 1);
    const endColor = form === 'hip' ? colors.roof : profile.timberUpper ? colors.wood ?? wall : wall;
    face([p3, p0, r0], endColor, 0.92, form === 'hip' ? [0, 1, 0] : [-1, 0, 0]);
    face([p1, p2, r1], endColor, 0.92, form === 'hip' ? [0, 1, 0] : [1, 0, 0]);
  }

  const box = (a, c, w, d, bottom, height) => {
    const corners = [[a-w/2,c-d/2],[a+w/2,c-d/2],[a+w/2,c+d/2],[a-w/2,c+d/2]];
    const upper = corners.map(([x,z]) => [x,bottom+height,z]);
    for (let i = 0; i < 4; i++) {
      const [x,z] = corners[i], [xx,zz] = corners[(i+1)%4];
      face([[x,bottom,z],[xx,bottom,zz],upper[(i+1)%4],upper[i]], colors.stone, 0.92, [x+xx-2*a,0,z+zz-2*c]);
    }
    face(upper, colors.stone, 1, [0,1,0]);
  };
  if (profile.chimney) {
    const a = halfA * 0.28;
    box(a, 0, 0.58, 0.58, wallHeight - 0.15, rise + 0.65);
  }
  if (profile.bellcote) {
    const a = halfA - 0.22, y = wallHeight + rise - 0.25;
    for (const c of [-0.32, 0.32]) box(a, c, 0.32, 0.22, y, 1.02);
    box(a, 0, 0.40, 0.94, y + 1.02, 0.24);
  }
  return true;
}
