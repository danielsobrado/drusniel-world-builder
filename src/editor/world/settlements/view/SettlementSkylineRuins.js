import { RUIN_KINDS, ruinForm } from '../ruins/ruinForms.js';

/** Linear colour of basalt masonry seen from far off. */
const BASALT = [0.085, 0.087, 0.1];
/** Steps of a broken wall drawn as one. */
const STEPS = 3;

const RUINS = new Set(RUIN_KINDS);

/** Emit what stands of a ruin's walls as plain slabs; false for any other kind. */
export function emitSkylineRuin(building, vertex, indices) {
  if (!RUINS.has(building.kind)) return false;
  const sin = Math.sin(building.yaw), cos = Math.cos(building.yaw);
  const point = ([x, y, z], shade) => vertex(building.x - cos * x + sin * z, building.pad + y, building.z + sin * x + cos * z, BASALT, shade);
  const face = (corners, shade) => { const [a, b, c, d] = corners.map((corner) => point(corner, shade)); indices.push(a, b, c, a, c, d); };
  for (const { host, length, thickness, step, count, top } of ruinForm(building.kind, building.variant).walls) {
    for (let index = 0; index < count; index += STEPS) {
      const last = Math.min(count, index + STEPS), [from, to] = [index, last].map((at) => -length / 2 + step * at);
      let stands = 0;
      for (let at = index; at < last; at += 1) stands += top(-length / 2 + step * (at + 0.5)) / (last - index);
      const corner = (u, v, d) => host.at(u, v, d);
      face([corner(from, -0.5, 0), corner(to, -0.5, 0), corner(to, stands, 0), corner(from, stands, 0)], 1);
      face([corner(to, -0.5, thickness), corner(from, -0.5, thickness), corner(from, stands, thickness), corner(to, stands, thickness)], 0.8);
      face([corner(from, stands, 0), corner(to, stands, 0), corner(to, stands, thickness), corner(from, stands, thickness)], 1.2);
    }
  }
  return true;
}
