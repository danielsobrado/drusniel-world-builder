import { FIXTURE_LAYOUT, FIXTURE_SCENES, pointLabel, rayBoxEntry } from './fixtureScene.mjs';

/**
 * Labels each pixel of a fixture capture with the analytic shadow masks (plan V10): trace the
 * recorded camera's ray to the first fixture surface, then ask `pointLabel` whether the sun
 * reaches that point clear, through leaves only, or not at all. Pure; fixture-local metres.
 * Code 0 is excluded (sky, canopy, solids that are not receivers, far ground, self-shadowed
 * faces and the 0.10 m edge band). `covered` is a point the sun reaches clear that lies under the
 * canopy patch, where V01 tints the sky fill; the sun shadow of the patch (`leaf`) falls metres
 * away and, under a low sun, beyond the soil square, where it alone is labelled.
 */
export const FIXTURE_REGIONS = Object.freeze([
  'ground:clear', 'ground:leaf', 'ground:opaque', 'stone:clear', 'stone:leaf', 'stone:opaque', 'doorway:beyond',
  'ground:covered', 'stone:covered',
]);
/** One WSC texel: the canopy coverage is filtered across the patch's border, so that band is excluded. */
export const CANOPY_BORDER_METRES = 1;
const CODES = new Map(FIXTURE_REGIONS.map((key, index) => [key, index + 1]));

/** Regions a scene must fill with ≥ minRegionPixels each, or the capture is invalid. */
export const REQUIRED_REGIONS = Object.freeze({
  occlusion: Object.freeze(['ground:clear', 'ground:covered', 'ground:leaf', 'ground:opaque']),
  'dense-fog': Object.freeze([]),
  'sealed-room': Object.freeze([]),
  'open-doorway': Object.freeze(['doorway:beyond']),
});

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = v => { const l = Math.hypot(...v); return v.map(x => x / l); };

/** The recorded camera, or one from a layout camera (position, lookAt, fovDegrees). */
export function fixtureCamera(camera, aspect = 16 / 9) {
  if (camera.forward) return { ...camera, aspect: camera.aspect ?? aspect };
  return { position: camera.position, forward: unit(sub(camera.lookAt, camera.position)), up: [0, 1, 0],
    fovDegrees: camera.fovDegrees, aspect };
}

/** Pixel centre rays of a perspective camera (vertical field of view, as three.js). */
export function cameraRays({ position, forward, up, fovDegrees, aspect }) {
  const f = unit(forward), r = unit(cross(f, up)), u = cross(r, f);
  const ty = Math.tan((fovDegrees * Math.PI) / 360), tx = ty * aspect;
  return (px, py, width, height) => {
    const nx = ((px + 0.5) / width) * 2 - 1, ny = 1 - ((py + 0.5) / height) * 2;
    return { origin: position, dir: unit([0, 1, 2].map(a => f[a] + r[a] * nx * tx + u[a] * ny * ty)) };
  };
}

/** The first fixture surface along a ray: `{ kind, t, point, normal, axis, throughOpening }` or null. */
export function traceFixture(origin, dir, definition, layout = FIXTURE_LAYOUT) {
  let best = null;
  const take = (t, kind, normal, axis) => { if (t > 1e-6 && (!best || t < best.t)) best = { kind, t, normal, axis }; };
  if (dir[1] < 0) {
    const t = -origin[1] / dir[1], x = origin[0] + dir[0] * t, z = origin[2] + dir[2] * t;
    const { centre, size } = layout.soil;
    const inside = Math.abs(x - centre[0]) <= size[0] / 2 && Math.abs(z - centre[2]) <= size[2] / 2;
    take(t, inside ? 'ground' : 'far', [0, 1, 0], 1);
  }
  const receivers = new Set(definition.receivers);
  for (const box of definition.solids) {
    const entry = rayBoxEntry(origin, dir, box);
    if (!entry) continue;
    if (entry.axis < 0) return null; // the camera stands inside a solid
    const normal = [0, 0, 0];
    normal[entry.axis] = entry.sign;
    take(entry.t, receivers.has(box) ? 'stone' : 'solid', normal, entry.axis);
  }
  if (definition.canopy && dir[1] > 0) {
    const { centre, size } = layout.canopy, t = (centre[1] - origin[1]) / dir[1];
    const x = origin[0] + dir[0] * t, z = origin[2] + dir[2] * t;
    if (Math.abs(x - centre[0]) <= size[0] / 2 && Math.abs(z - centre[2]) <= size[2] / 2) take(t, 'canopy', [0, -1, 0], 1);
  }
  if (!best) return null;
  best.point = [0, 1, 2].map(a => origin[a] + dir[a] * best.t);
  if (definition.opening) {
    const entry = rayBoxEntry(origin, dir, definition.opening);
    best.throughOpening = !!entry && entry.t < best.t;
  } else best.throughOpening = false;
  return best;
}

/** `covered` under the canopy patch, `clear` away from it, null within a texel of its border. */
function skyLabel([x, , z], { canopy: { centre, size } }) {
  const beyond = Math.max(Math.abs(x - centre[0]) - size[0] / 2, Math.abs(z - centre[2]) - size[2] / 2);
  if (Math.abs(beyond) < CANOPY_BORDER_METRES) return null;
  return beyond < 0 ? 'covered' : 'clear';
}

/** The region key of one traced hit, or null when the pixel is excluded. */
export function hitRegion(hit, sun, definition, layout = FIXTURE_LAYOUT) {
  if (!hit) return null;
  if (hit.throughOpening) return hit.kind === 'solid' ? null : 'doorway:beyond';
  const beyondSoil = hit.kind === 'far' && definition.canopy;
  if (hit.kind !== 'ground' && hit.kind !== 'stone' && !beyondSoil) return null;
  if (hit.normal[0] * sun[0] + hit.normal[1] * sun[1] + hit.normal[2] * sun[2] <= 0) return null;
  const tangents = [0, 1, 2].filter(axis => axis !== hit.axis);
  const label = pointLabel(hit.point, sun, { layout, boxes: definition.solids, canopy: definition.canopy, tangents });
  if (beyondSoil) return label === 'leaf' ? 'ground:leaf' : null;
  if (label === 'edge') return null;
  const region = label === 'clear' && definition.canopy ? skyLabel(hit.point, layout) : label;
  return region && `${hit.kind}:${region}`;
}

/**
 * @param {{ width: number, height: number, camera: object, sun: number[], scene: string }} input
 * @returns {{ labels: Uint8Array, counts: Record<string, number>, regions: readonly string[] }}
 */
export function labelFixturePixels({ width, height, camera, sun, scene, layout = FIXTURE_LAYOUT }) {
  const definition = FIXTURE_SCENES[scene];
  if (!definition) throw new Error(`Unknown vegetation fixture scene ${scene}.`);
  if (!(sun?.[1] > 0)) throw new Error('Fixture labels need a sun above the horizon.');
  const ray = cameraRays(fixtureCamera(camera, width / height));
  const labels = new Uint8Array(width * height);
  const counts = Object.fromEntries(FIXTURE_REGIONS.map(key => [key, 0]));
  for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
    const { origin, dir } = ray(px, py, width, height);
    const key = hitRegion(traceFixture(origin, dir, definition, layout), sun, definition, layout);
    if (!key) continue;
    labels[py * width + px] = CODES.get(key);
    counts[key]++;
  }
  return { labels, counts, regions: FIXTURE_REGIONS };
}
