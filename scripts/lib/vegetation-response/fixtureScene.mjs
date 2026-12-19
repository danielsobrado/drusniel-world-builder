/**
 * The deterministic occlusion and visibility fixture of the vegetation response plan
 * (docs/plans/vegetation-lighting-and-motion-2026-12-18.md, V10 "Required capture manifest").
 * Pure data and geometry: the browser driver places these boxes with production materials,
 * and the scorer labels pixels with the analytic shadow masks below. Metres, y up.
 */
export const FIXTURE_SEED = 4217;
export const EDGE_BAND_METRES = 0.10;

export const FIXTURE_LAYOUT = Object.freeze({
  soil: { centre: [0, 0, 0], size: [24, 0, 24], albedoLinear: 0.2 },
  canopy: { centre: [0, 8, 0], size: [12, 0, 12], coverage: 0.9, colourLinear: [0.12, 0.42, 0.09] },
  bareStrip: { centre: [9, 0, 0], size: [4, 0, 24] },
  roof: { min: [-5, 3, -2], max: [-1, 3.1, 2] },
  wall: { min: [-5.1, 0, -2], max: [-5, 3, 2] },
  openPatch: { centre: [3, 0, 0], size: [4, 0, 4] },
  doorway: { min: [8, 0, -6], max: [8.2, 3, 6], opening: { min: [8, 0, -0.6], max: [8.2, 2.2, 0.6] } },
  camera: { position: [0, 1.7, 10], lookAt: [0, 1, 0], fovDegrees: 68 },
});

export const OPAQUE_BOXES = Object.freeze([FIXTURE_LAYOUT.roof, FIXTURE_LAYOUT.wall]);

const normalize = v => { const l = Math.hypot(...v); return v.map(x => x / l); };

/** The analytic test suns, normalize([±0.6, 1, 0.25]). */
export const FIXTURE_SUNS = Object.freeze({ east: normalize([0.6, 1, 0.25]), west: normalize([-0.6, 1, 0.25]) });

/** Slab test: does the ray from `origin` along `dir` hit the box at t > epsilon? */
export function rayHitsBox(origin, dir, box, epsilon = 1e-6) {
  let near = -Infinity, far = Infinity;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(dir[a]) < 1e-12) {
      if (origin[a] < box.min[a] || origin[a] > box.max[a]) return false;
      continue;
    }
    let t1 = (box.min[a] - origin[a]) / dir[a], t2 = (box.max[a] - origin[a]) / dir[a];
    if (t1 > t2) [t1, t2] = [t2, t1];
    near = Math.max(near, t1); far = Math.min(far, t2);
    if (near > far) return false;
  }
  return far > epsilon;
}

/** True when a box blocks the sun from `point`. */
export function sunBlocked(point, sun, boxes = OPAQUE_BOXES) {
  return boxes.some(box => rayHitsBox(point, sun, box));
}

const inRect = (x, z, { centre, size }) => Math.abs(x - centre[0]) <= size[0] / 2 && Math.abs(z - centre[2]) <= size[2] / 2;

/**
 * Label of a ground point: `opaque` (a roof or wall blocks the sun), `leaf` (only the canopy
 * patch lies on the sun ray), `clear`, or `edge` (a 0.10 m neighbour disagrees, excluded).
 */
export function groundLabel(x, z, sun, { layout = FIXTURE_LAYOUT, boxes = OPAQUE_BOXES, edge = EDGE_BAND_METRES } = {}) {
  const raw = (px, pz) => {
    const point = [px, 0, pz];
    if (sunBlocked(point, sun, boxes)) return 'opaque';
    const t = (layout.canopy.centre[1] - point[1]) / sun[1];
    if (t > 0 && inRect(px + sun[0] * t, pz + sun[2] * t, layout.canopy)) return 'leaf';
    return 'clear';
  };
  const label = raw(x, z);
  for (const [dx, dz] of [[edge, 0], [-edge, 0], [0, edge], [0, -edge]]) if (raw(x + dx, z + dz) !== label) return 'edge';
  return label;
}

/** A ground label grid over the soil square, row-major from (-12,-12). */
export function groundLabelGrid(sun, { step = 0.25, layout = FIXTURE_LAYOUT } = {}) {
  const half = layout.soil.size[0] / 2, n = Math.round((2 * half) / step) + 1;
  const labels = new Array(n * n), counts = { opaque: 0, leaf: 0, clear: 0, edge: 0 };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const label = groundLabel(-half + i * step, -half + j * step, sun, { layout });
    labels[j * n + i] = label; counts[label]++;
  }
  return { step, size: n, labels, counts };
}
