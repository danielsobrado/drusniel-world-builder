/**
 * The deterministic occlusion and visibility fixture of the vegetation response plan
 * (docs/plans/vegetation/vegetation-lighting-and-motion-2026-12-18.md, V10 "Required capture manifest").
 * Pure data and geometry, shared by the browser scene (VegetationFixtureScene.js), which places
 * these boxes with production shading, and the node scorer, which labels pixels with the
 * analytic shadow masks below. Fixture-local metres, y up, origin on the flat ground.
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

/** Neutral stone receivers: under the roof, under the canopy, and in the open patch. */
export const FIXTURE_STONES = Object.freeze([
  { min: [-4, 0, -0.5], max: [-3, 0.3, 0.5] },
  { min: [-0.5, 0, 2.5], max: [0.5, 0.3, 3.5] },
  { min: [2.5, 0, -0.5], max: [3.5, 0.3, 0.5] },
]);

export const OPAQUE_BOXES = Object.freeze([FIXTURE_LAYOUT.roof, FIXTURE_LAYOUT.wall]);

const box = (min, max) => Object.freeze({ min, max });
const { doorway } = FIXTURE_LAYOUT;
const { opening } = doorway;

/** A room west of the doorway wall: the doorway's wall, three walls and a ceiling. */
export const FIXTURE_ROOM = Object.freeze({
  shell: Object.freeze([
    box([2, 0, -6], [2.2, 3, 6]),
    box([2, 0, -6.2], [8.2, 3, -6]),
    box([2, 0, 6], [8.2, 3, 6.2]),
    box([2, 3, -6.2], [8.2, 3.1, 6.2]),
    box([doorway.min[0], 0, doorway.min[2]], [doorway.max[0], doorway.max[1], opening.min[2]]),
    box([doorway.min[0], 0, opening.max[2]], [doorway.max[0], doorway.max[1], doorway.max[2]]),
    box([doorway.min[0], opening.max[1], opening.min[2]], [doorway.max[0], doorway.max[1], opening.max[2]]),
  ]),
  door: box(opening.min, opening.max),
  camera: Object.freeze({ position: [3, 1.7, 0], lookAt: [8, 1.2, 0], fovDegrees: 68 }),
});

/**
 * The capture scenes. `solids` are opaque, cast shadows and reach the V02 caster feed;
 * `receivers` are the solids whose pixels are scored; `canopy` places the leaf patch (shadow
 * caster and WSC canopy, never a solid); `opening` is the doorway whose far side must not lose
 * detail; `fogDensity` is the sky fog's base density for the scene; `hideLayers` are scatter
 * layers kept out of the scored ground; `ownsSolids` lets the boxes alone answer the caster feed
 * (fixtureCasterSource).
 */
export const FIXTURE_SCENES = Object.freeze({
  occlusion: Object.freeze({
    solids: Object.freeze([...OPAQUE_BOXES, ...FIXTURE_STONES]), receivers: FIXTURE_STONES, canopy: true,
    opening: null, fogDensity: null, camera: FIXTURE_LAYOUT.camera, ownsSolids: true,
    hideLayers: Object.freeze(['grass', 'flowers', 'details', 'trees', 'bushes', 'rocks', 'crags', 'tropical']),
  }),
  'dense-fog': Object.freeze({
    solids: Object.freeze([]), receivers: Object.freeze([]), canopy: false, opening: null, fogDensity: 0.04,
    camera: FIXTURE_LAYOUT.camera, hideLayers: Object.freeze([]),
  }),
  'sealed-room': Object.freeze({
    solids: Object.freeze([...FIXTURE_ROOM.shell, FIXTURE_ROOM.door]), receivers: Object.freeze([]), canopy: false,
    opening: null, fogDensity: null, camera: FIXTURE_ROOM.camera, hideLayers: Object.freeze([]),
  }),
  'open-doorway': Object.freeze({
    solids: FIXTURE_ROOM.shell, receivers: Object.freeze([]), canopy: false, opening: FIXTURE_ROOM.door,
    fogDensity: null, camera: FIXTURE_ROOM.camera, hideLayers: Object.freeze([]),
  }),
});

/** The scene a manifest shot captures: its `scene`, or the fixture itself (`occlusion`). */
export function fixtureSceneId(shot) {
  const id = shot.scene ?? shot.fixture;
  if (!FIXTURE_SCENES[id]) throw new Error(`Unknown vegetation fixture scene ${id}.`);
  return id;
}

const normalize = v => { const l = Math.hypot(...v); return v.map(x => x / l); };

/** The analytic test suns, normalize([±0.6, 1, 0.25]). */
export const FIXTURE_SUNS = Object.freeze({ east: normalize([0.6, 1, 0.25]), west: normalize([-0.6, 1, 0.25]) });

/** Slab test: does the ray from `origin` along `dir` hit the box at t > epsilon? */
export function rayHitsBox(origin, dir, box, epsilon = 1e-6) {
  return rayBoxEntry(origin, dir, box, epsilon) !== null;
}

/**
 * First crossing of the box ahead of `origin`: `{ t, axis, sign }` of the entered face (axis −1
 * when the origin is inside), or null.
 */
export function rayBoxEntry(origin, dir, box, epsilon = 1e-6) {
  let near = -Infinity, far = Infinity, axis = -1, sign = 0;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(dir[a]) < 1e-12) {
      if (origin[a] < box.min[a] || origin[a] > box.max[a]) return null;
      continue;
    }
    let t1 = (box.min[a] - origin[a]) / dir[a], t2 = (box.max[a] - origin[a]) / dir[a];
    const entersMin = t1 <= t2;
    if (!entersMin) [t1, t2] = [t2, t1];
    if (t1 > near) { near = t1; axis = a; sign = entersMin ? -1 : 1; }
    far = Math.min(far, t2);
    if (near > far) return null;
  }
  if (!(far > epsilon)) return null;
  return near > epsilon ? { t: near, axis, sign } : { t: 0, axis: -1, sign: 0 };
}

/** True when a box blocks the sun from `point`. */
export function sunBlocked(point, sun, boxes = OPAQUE_BOXES) {
  return boxes.some(box => rayHitsBox(point, sun, box));
}

const inRect = (x, z, { centre, size }) => Math.abs(x - centre[0]) <= size[0] / 2 && Math.abs(z - centre[2]) <= size[2] / 2;

function rawLabel(point, sun, layout, boxes, canopy) {
  if (sunBlocked(point, sun, boxes)) return 'opaque';
  if (!canopy) return 'clear';
  const t = (layout.canopy.centre[1] - point[1]) / sun[1];
  if (t > 0 && inRect(point[0] + sun[0] * t, point[2] + sun[2] * t, layout.canopy)) return 'leaf';
  return 'clear';
}

/**
 * Label of a lit surface point: `opaque` (a solid blocks the sun), `leaf` (only the canopy
 * patch lies on the sun ray), `clear`, or `edge` (a neighbour 0.10 m along the surface
 * disagrees, excluded). `tangents` are the two in-surface axes (ground: x and z).
 */
export function pointLabel(point, sun, {
  layout = FIXTURE_LAYOUT, boxes = OPAQUE_BOXES, edge = EDGE_BAND_METRES, canopy = true, tangents = [0, 2],
} = {}) {
  const label = rawLabel(point, sun, layout, boxes, canopy);
  for (const axis of tangents) for (const offset of [edge, -edge]) {
    const neighbour = [...point];
    neighbour[axis] += offset;
    if (rawLabel(neighbour, sun, layout, boxes, canopy) !== label) return 'edge';
  }
  return label;
}

/** Label of a ground point (see `pointLabel`). */
export function groundLabel(x, z, sun, { layout = FIXTURE_LAYOUT, boxes = OPAQUE_BOXES, edge = EDGE_BAND_METRES } = {}) {
  return pointLabel([x, 0, z], sun, { layout, boxes, edge });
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
