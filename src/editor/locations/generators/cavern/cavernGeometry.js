import { SHELVES } from './CavernRock.js';
import { turnedPoint } from './TurnedBuilder.js';

/** Plan-level geometry of a cavern city: places are the ledge, the market and the districts. */

export const P = (x, y, z) => ({ x, y, z });

/** Which way along its own across-axis a district looks onto the void, and how far in from the edge a road may land. */
const FRONT = { homes: [1, 0, 0], compound: [-1, 0, 0], beds: [0, 0, 1] };
const ALONG = { homes: [0, 0, 1], compound: [0, 0, 1], beds: [1, 0, 0] };
/** Clear walking strip between a district's front edge and what stands in it, from its middle. */
export const LANE = { homes: 2, compound: 6, beds: 6.6 };
const FRONT_EDGE = 7.6;

/** The turn that makes a district of `role` look along the plan direction (dx, dz). */
export function facing(role, dx, dz) {
  const [fx, , fz] = FRONT[role];
  return Math.atan2(fx, fz) === 0 ? Math.atan2(dx, dz) : Math.atan2(dx, dz) - Math.atan2(fx, fz);
}

/** A point on a district: `along` its length, `out` from its middle toward the void. */
export function spot({ role, at, yaw }, along, out = FRONT_EDGE) {
  const f = FRONT[role], a = ALONG[role];
  return turnedPoint(at, yaw, [f[0] * out + a[0] * along, 0, f[2] * out + a[2] * along]);
}

/** A point just inside a round place's rim, toward `target`. */
export function rim({ at, radius }, target, inset = 2.1) {
  const dx = target.x - at.x, dz = target.z - at.z, length = Math.hypot(dx, dz) || 1;
  return P(at.x + dx / length * (radius - inset), at.y, at.z + dz / length * (radius - inset));
}

/** How far a plan point is outside a place; negative inside it. */
export function outside(place, x, z) {
  const dx = x - place.at.x, dz = z - place.at.z;
  if (place.radius) return Math.hypot(dx, dz) - place.radius;
  const halfWidth = place.halfWidth ?? SHELVES[place.role].halfWidth;
  const c = Math.cos(place.yaw), s = Math.sin(place.yaw);
  // Back into the district's own frame.
  const x0 = dx * c - dz * s, z0 = dx * s + dz * c;
  const alongX = place.role === 'beds';
  const ax = Math.abs(x0) - (alongX ? place.halfLength : halfWidth), az = Math.abs(z0) - (alongX ? halfWidth : place.halfLength);
  return ax > 0 && az > 0 ? Math.hypot(ax, az) : Math.max(ax, az);
}

/** Points round a place's edge and through its middle, close enough together that no other place slips between. */
export function outline(place, step = 4) {
  const { at } = place, points = [at];
  if (place.radius) {
    const count = Math.ceil(Math.PI * 2 * place.radius / step);
    for (let i = 0; i < count; i += 1) points.push(P(at.x + Math.cos(i / count * Math.PI * 2) * place.radius, at.y, at.z + Math.sin(i / count * Math.PI * 2) * place.radius));
    return points;
  }
  const halfWidth = place.halfWidth ?? SHELVES[place.role].halfWidth;
  for (let along = -place.halfLength; along <= place.halfLength + 0.01; along += place.halfLength / Math.ceil(place.halfLength / step)) {
    for (const out of [-halfWidth, 0, halfWidth]) {
      points.push(turnedPoint(at, place.yaw, place.role === 'beds' ? [along, 0, out] : [out, 0, along]));
    }
  }
  return points;
}

export const lerp = (a, b, t) => P(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
export const flat = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);
