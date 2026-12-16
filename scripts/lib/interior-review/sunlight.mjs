import { SIDE_PANE } from '../../../src/editor/world/settlements/view/interior/WindowFrame.js';

const OFFSET = 0.01;
/** Clear of the lattice, whose fine bars dim the whole patch alike. */
const CLEARANCE = 0.06;
const AREA = 4 * SIDE_PANE.halfWidth * SIDE_PANE.height / 2;
const RADIANS = Math.PI / 180;

/** Toward a sun `azimuth` degrees off the normal of the left (-1) or right (1) window, in the footprint frame. */
export function sunThrough(side, azimuth, elevation) {
  const level = Math.cos(elevation * RADIANS);
  return [side * level * Math.cos(azimuth * RADIANS), Math.sin(elevation * RADIANS), level * Math.sin(azimuth * RADIANS)];
}

/** The same fade at grazing angles as the drawn patch (WindowProjection). */
export function paneFlux([x]) {
  const t = Math.min(1, Math.max(0, (Math.abs(x) - 0.04) / 0.24));
  return AREA * Math.abs(x) * t * t * (3 - 2 * t);
}

function paneSamples(frame, side, [across, up]) {
  const x = side < 0 ? frame.left + CLEARANCE : frame.right - CLEARANCE;
  return Array.from({ length: across * up }, (_, i) => [
    x,
    frame.center + ((Math.floor(i / across) + 0.5) / up - 0.5) * SIDE_PANE.height,
    frame.middle + ((i % across + 0.5) / across * 2 - 1) * SIDE_PANE.halfWidth,
  ]);
}

/** Where the sun's beam really lands, as small lights of unit flux between them. */
export function tracedPatch({ tracer, normals, indices }, reflectance, frame, side, sun, samples) {
  const origins = paneSamples(frame, side, samples), lights = [];
  for (const [x, y, z] of origins) {
    if (!tracer.cast(x, y, z, -sun[0], -sun[1], -sun[2])) continue;
    const at = indices[tracer.triangle * 3] * 3;
    const n = [normals[at], normals[at + 1], normals[at + 2]];
    if (n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2] <= 0) continue;
    const t = tracer.distance;
    lights.push({ at: [x - sun[0] * t, y - sun[1] * t, z - sun[2] * t], n,
      flux: (0.2126 * reflectance[at] + 0.7152 * reflectance[at + 1] + 0.0722 * reflectance[at + 2]) / origins.length });
  }
  return lights;
}

/** Where it would land in the empty room: what a vertex shader can work out. `depth` is unknown to it today. */
export function projectedPatch({ x0, x1, back, inner }, floor, frame, side, sun, samples, depth) {
  const origins = paneSamples(frame, side, samples);
  return origins.map(([x, y, z]) => {
    let t = (y - floor) / sun[1], n = [0, 1, 0];
    const wall = (side < 0 ? x1 - x : x - x0) / Math.abs(sun[0]);
    if (wall < t) [t, n] = [wall, [side, 0, 0]];
    const end = depth && sun[2] ? (sun[2] > 0 ? z - back : z - inner) / sun[2] : Infinity;
    if (end < t) [t, n] = [end, [0, 0, Math.sign(sun[2])]];
    return { at: [x - sun[0] * t, y - sun[1] * t, z - sun[2] * t], n, flux: 1 / origins.length };
  });
}

/** Light a surface point receives from a patch, in the units of the drawn patch per unit of `paneFlux`. */
export function fromPatch(lights, [x, y, z], [nx, ny, nz], size, tracer = null) {
  let sum = 0;
  const px = x + nx * OFFSET, py = y + ny * OFFSET, pz = z + nz * OFFSET;
  for (const { at, n, flux } of lights) {
    const dx = at[0] + n[0] * OFFSET - px, dy = at[1] + n[1] * OFFSET - py, dz = at[2] + n[2] * OFFSET - pz;
    const squared = dx * dx + dy * dy + dz * dz;
    const receive = nx * dx + ny * dy + nz * dz, send = -(n[0] * dx + n[1] * dy + n[2] * dz);
    if (receive <= 0 || send <= 0) continue;
    if (tracer?.cast(px, py, pz, dx, dy, dz, 1, true)) continue;
    // A small light stands for an area, so it stays finite beside it.
    sum += flux * receive * send / (squared * (Math.PI * squared + size));
  }
  return sum;
}

/** Bilinear weights of a sun among baked ones spread evenly over a range of angles. */
export function basisWeights([across, up], [azimuth0, azimuth1], [elevation0, elevation1], azimuth, elevation) {
  const place = (value, low, high, count) => Math.min(count - 1, Math.max(0, (value - low) / (high - low) * (count - 1)));
  const u = place(azimuth, azimuth0, azimuth1, across), v = place(elevation, elevation0, elevation1, up);
  return Array.from({ length: across * up }, (_, i) =>
    Math.max(0, 1 - Math.abs(u - i % across)) * Math.max(0, 1 - Math.abs(v - Math.floor(i / across))));
}
export const basisAngles = ([across, up], [a0, a1], [e0, e1]) => Array.from({ length: across * up }, (_, i) => [
  a0 + (a1 - a0) * (i % across) / (across - 1), e0 + (e1 - e0) * Math.floor(i / across) / (up - 1)]);
export const patchArea = (sun, samples, n) => paneFlux(sun) / samples / Math.max(0.1, Math.abs(n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]));
