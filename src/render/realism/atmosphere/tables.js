// P5 tables (06-atmosphere, "Tables"): transmittance, two-iteration diffuse, sky and the
// cumulative aerial L/T volumes, on endpoint grids i/(n-1), stored as half-float RGB the
// way the RGBA16F textures will hold them. Built in a separate generation, never on the
// main thread in production; the same code is the CPU reference.
import { atmosphereSegment, horizonCosine, raySphere } from './intersect.js';
import { integrateRay, integrateTransmittance, quadraticEndpoints } from './integrate.js';
import {
  aerialDepthCoordinate, elevationCoordinate, elevationFromCoordinate, relativeAzimuthCoordinate,
} from './sampling.js';

const GOLDEN = 0.6180339887498949;
const fract = x => x - Math.floor(x);

/** Round to IEEE half precision (normal range), as an RGBA16F texel stores it. */
export function toHalf(v) {
  if (v === 0 || !Number.isFinite(v)) return v;
  const a = Math.abs(v);
  if (a < 6.103515625e-5) return Math.sign(v) * Math.round(a / 5.960464477539063e-8) * 5.960464477539063e-8;
  const step = 2 ** (Math.floor(Math.log2(a)) - 10);
  return Math.sign(v) * Math.round(a / step) * step;
}

function createGrid(dims) {
  const count = dims.reduce((p, n) => p * n, 1);
  return { dims: [...dims], data: new Float32Array(count * 3) };
}

function writeTexel(grid, index, rgb) {
  for (let c = 0; c < 3; c += 1) grid.data[index * 3 + c] = toHalf(rgb[c]);
}

/** Bilinear lookup at normalized (x, y) on an endpoint grid; clamped to the edges. */
export function sample2D(grid, x, y) {
  const [w, h] = grid.dims;
  const fx = Math.min(w - 1, Math.max(0, x * (w - 1)));
  const fy = Math.min(h - 1, Math.max(0, y * (h - 1)));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const at = (i, j, c) => grid.data[(j * w + i) * 3 + c];
  return [0, 1, 2].map(c => (at(x0, y0, c) * (1 - tx) + at(x1, y0, c) * tx) * (1 - ty)
    + (at(x0, y1, c) * (1 - tx) + at(x1, y1, c) * tx) * ty);
}

function altitudeCoordinate(params, h) {
  return Math.sqrt(Math.min(1, Math.max(0, h / (params.Rt - params.R))));
}

function altitudeFromCoordinate(params, y) {
  return (params.Rt - params.R) * y * y;
}

/** Transmittance to the top, x = (cosZenith+1)/2, y = sqrt(h/100); blocked texels hold the horizon tangent. */
export function buildTransmittanceTable(medium, [w, h], segments) {
  const { params } = medium;
  const grid = createGrid([w, h]);
  for (let j = 0; j < h; j += 1) {
    const r = params.R + altitudeFromCoordinate(params, j / (h - 1));
    const horizon = horizonCosine(params.R, r);
    for (let i = 0; i < w; i += 1) {
      const mu = Math.max(2 * i / (w - 1) - 1, horizon + 1e-6);
      const d = [Math.sqrt(Math.max(0, 1 - mu * mu)), mu, 0];
      const top = raySphere([0, r, 0], d, params.Rt, r - params.Rt);
      writeTexel(grid, j * w + i, integrateTransmittance(medium, r, d, Math.max(0, top[1]), segments));
    }
  }
  return grid;
}

/** Sun transmittance at radius r; zero when the sun is below the geometric horizon (tested before filtering). */
export function lookupTransmittance(table, params, r, sunCos) {
  if (sunCos < horizonCosine(params.R, r)) return [0, 0, 0];
  return sample2D(table, (sunCos + 1) / 2, altitudeCoordinate(params, r - params.R));
}

export function lookupDiffuse(table, params, h, sunCos) {
  return sample2D(table, (sunCos + 1) / 2, altitudeCoordinate(params, h));
}

/** Two iterations of the bounded diffuse approximation over 16 equal-solid-angle directions. */
export function buildDiffuseTable(medium, transmittance, [w, h], { iterations, directions, segments, clamp }) {
  const { params } = medium;
  const sun = (r, cos) => lookupTransmittance(transmittance, params, r, cos);
  let previous = null;
  const dirs = Array.from({ length: directions }, (_, i) => {
    const y = 2 * (i + 0.5) / directions - 1;
    const phi = 2 * Math.PI * fract(GOLDEN * i);
    const rh = Math.sqrt(1 - y * y);
    return [Math.cos(phi) * rh, y, Math.sin(phi) * rh];
  });
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const grid = createGrid([w, h]);
    const diffuse = previous ? (hh, cos) => lookupDiffuse(previous, params, hh, cos) : null;
    for (let j = 0; j < h; j += 1) {
      const r = params.R + altitudeFromCoordinate(params, j / (h - 1));
      for (let i = 0; i < w; i += 1) {
        const sunCos = 2 * i / (w - 1) - 1;
        const toSun = [Math.sqrt(Math.max(0, 1 - sunCos * sunCos)), sunCos, 0];
        const sum = [0, 0, 0];
        for (const d of dirs) {
          const segment = atmosphereSegment(r, d, params.R, params.Rt);
          const state = integrateRay(medium, {
            radius: r, d, toSun, endpoints: quadraticEndpoints(segment.distance, segments), sunTransmittance: sun, diffuse,
          });
          if (segment.hitsGround) {
            const p = [d[0] * segment.distance, r + d[1] * segment.distance, d[2] * segment.distance];
            const length = Math.hypot(...p);
            const groundCos = (p[0] * toSun[0] + p[1] * toSun[1] + p[2] * toSun[2]) / length;
            const Tg = sun(params.R + 1e-9, groundCos);
            for (let c = 0; c < 3; c += 1) state.L[c] += state.T[c] * params.groundAlbedo * Tg[c] * Math.max(0, groundCos) / Math.PI;
          }
          for (let c = 0; c < 3; c += 1) sum[c] += state.L[c];
        }
        writeTexel(grid, j * w + i, sum.map(s => Math.min(clamp, Math.max(0, s / directions))));
      }
    }
    previous = grid;
  }
  return previous;
}

/** Relative-azimuth, elevation-mapped view direction with the sun at azimuth 0. */
export function viewFromCoordinates(u, v) {
  const phi = u * Math.PI;
  const y = elevationFromCoordinate(v);
  const rh = Math.sqrt(Math.max(0, 1 - y * y));
  return [Math.cos(phi) * rh, y, Math.sin(phi) * rh];
}

function sunVector(elevationRad) {
  return [Math.cos(elevationRad), Math.sin(elevationRad), 0];
}

/** Sky radiance to the boundary for one observer altitude and sun elevation (unit white sun). */
export function buildSkyTable(medium, transmittance, diffuseTable, [w, h], segments, { altitudeKm, sunElevationRad }) {
  const { params } = medium;
  const grid = createGrid([w, h]);
  const r = params.R + altitudeKm;
  const toSun = sunVector(sunElevationRad);
  const sun = (rr, cos) => lookupTransmittance(transmittance, params, rr, cos);
  const diffuse = (hh, cos) => lookupDiffuse(diffuseTable, params, hh, cos);
  for (let j = 0; j < h; j += 1) {
    for (let i = 0; i < w; i += 1) {
      const d = viewFromCoordinates(i / (w - 1), j / (h - 1));
      const segment = atmosphereSegment(r, d, params.R, params.Rt);
      const state = integrateRay(medium, { radius: r, d, toSun, endpoints: quadraticEndpoints(segment.distance, segments), sunTransmittance: sun, diffuse });
      writeTexel(grid, j * w + i, state.L);
    }
  }
  return Object.assign(grid, { altitudeKm, sunElevationRad });
}

/** Cumulative aerial L and T at slice boundaries D_k = reach·(k/(depth-1))², four equal substeps each. */
export function buildAerialVolumes(medium, transmittance, diffuseTable, [w, h, depth], substeps, { altitudeKm, sunElevationRad, reachKm }) {
  const { params } = medium;
  const L = createGrid([w, h, depth]);
  const T = createGrid([w, h, depth]);
  const r = params.R + altitudeKm;
  const toSun = sunVector(sunElevationRad);
  const sun = (rr, cos) => lookupTransmittance(transmittance, params, rr, cos);
  const diffuse = (hh, cos) => lookupDiffuse(diffuseTable, params, hh, cos);
  for (let j = 0; j < h; j += 1) {
    for (let i = 0; i < w; i += 1) {
      const d = viewFromCoordinates(i / (w - 1), j / (h - 1));
      const boundary = atmosphereSegment(r, d, params.R, params.Rt).distance;
      const state = { L: [0, 0, 0], T: [1, 1, 1] };
      let reached = 0;
      for (let k = 0; k < depth; k += 1) {
        const D = Math.min(boundary, reachKm * (k / (depth - 1)) ** 2);
        if (D > reached) {
          const endpoints = Array.from({ length: substeps + 1 }, (_, s) => reached + (D - reached) * s / substeps);
          integrateRay(medium, { radius: r, d, toSun, endpoints, sunTransmittance: sun, diffuse, state });
          reached = D;
        }
        const index = (k * h + j) * w + i;
        writeTexel(L, index, state.L);
        writeTexel(T, index, state.T);
      }
    }
  }
  return { L, T, altitudeKm, sunElevationRad, reachKm };
}

function sample3D(grid, x, y, z) {
  const [w, h, depth] = grid.dims;
  const fz = Math.min(depth - 1, Math.max(0, z * (depth - 1)));
  const z0 = Math.floor(fz);
  const z1 = Math.min(depth - 1, z0 + 1);
  const tz = fz - z0;
  const slice = k => sample2D({ dims: [w, h], data: grid.data.subarray(k * w * h * 3, (k + 1) * w * h * 3) }, x, y);
  const a = slice(z0);
  const b = slice(z1);
  return a.map((v, c) => v * (1 - tz) + b[c] * tz);
}

/** Aerial L and T for a view direction and distance; past the reach blend L toward the sky and T toward 0. */
export function lookupAerial(volumes, sky, view, toSunXZ, distanceKm, fadeKmRange) {
  const x = relativeAzimuthCoordinate(view, toSunXZ);
  const y = elevationCoordinate(view[1]);
  const z = aerialDepthCoordinate(distanceKm, volumes.reachKm);
  const L = sample3D(volumes.L, x, y, z);
  const T = sample3D(volumes.T, x, y, z);
  const [a, b] = fadeKmRange;
  const t = Math.min(1, Math.max(0, (distanceKm - a) / (b - a)));
  const fade = t * t * (3 - 2 * t);
  if (fade === 0) return { L, T };
  const skyL = sample2D(sky, x, y);
  return { L: L.map((v, c) => v + (skyL[c] - v) * fade), T: T.map(v => v * (1 - fade)) };
}

export function lookupSky(sky, view, toSunXZ) {
  return sample2D(sky, relativeAzimuthCoordinate(view, toSunXZ), elevationCoordinate(view[1]));
}
