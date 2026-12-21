// P5 regional and local effects (06-atmosphere, "Regional and local effects"): the
// semantic tag table resolved top to bottom, frame-rate-independent smoothing, and up
// to two local fog volumes integrated in metres along the view segment.
import { rayBox } from './intersect.js';
import { stepSegment } from './integrate.js';

/** The first table row whose id is among the tags, else temperate. */
export function resolveRegion(params, tags = []) {
  const set = new Set(tags);
  return params.regions.find(row => set.has(row.id)) ?? params.regions.find(row => row.id === 'temperate');
}

/** Exponential smoothing factor 1 - exp(-dt/τ) with τ = regionSmoothingSeconds. */
export function regionBlend(params, dtSeconds) {
  return 1 - Math.exp(-Math.max(0, dtSeconds) / params.regionSmoothingSeconds);
}

function edgeDistance(point, box) {
  let d = Infinity;
  for (let k = 0; k < 3; k += 1) d = Math.min(d, point[k] - box.min[k], box.max[k] - point[k]);
  return Math.max(0, d);
}

function hermite(x) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

/**
 * Integrate the admitted local volumes along a view segment.
 * @param {{ origin: number[], direction: number[], depthM: number }} view
 * @param {{ id: string, min: number[], max: number[], floorY: number, extinction: number,
 *   scaleHeight: number, colour: number[] }[]} boxes colour = local sky or indoor ambient × tint
 * @returns {{ L: number[], T: number[], used: string[] }|null} null keeps the existing fog
 */
export function integrateLocalVolumes(params, tier, view, boxes) {
  if (!boxes.length || !Number.isFinite(view.depthM)) return null;
  const { maxActive, reachM, samples } = params.localVolumes;
  const hits = boxes.map(box => ({ box, span: rayBox(view.origin, view.direction, box.min, box.max) }))
    .filter(entry => entry.span && entry.span[0] < Math.min(view.depthM, reachM))
    .sort((a, b) => a.span[0] - b.span[0] || (a.box.id < b.box.id ? -1 : a.box.id > b.box.id ? 1 : 0))
    .slice(0, maxActive);
  if (!hits.length) return null;
  const limit = Math.min(view.depthM, reachM);
  const start = Math.min(...hits.map(entry => entry.span[0]));
  const end = Math.min(limit, Math.max(...hits.map(entry => entry.span[1])));
  const n = samples[tier] ?? samples.reduced;
  const ds = (end - start) / n;
  const state = { L: [0, 0, 0], T: [1, 1, 1] };
  for (let i = 0; i < n && ds > 0; i += 1) {
    const s = start + (i + 0.5) * ds;
    const p = view.direction.map((c, k) => view.origin[k] + c * s);
    let sigma = 0;
    const source = [0, 0, 0];
    for (const { box } of hits) {
      if (p.some((c, k) => c < box.min[k] || c > box.max[k])) continue;
      const local = box.extinction * Math.exp(-Math.max(0, p[1] - box.floorY) / box.scaleHeight) * hermite(edgeDistance(p, box));
      sigma += local;
      for (let c = 0; c < 3; c += 1) source[c] += local * box.colour[c];
    }
    stepSegment(state, [sigma, sigma, sigma], source, ds);
  }
  return { ...state, used: hits.map(entry => entry.box.id) };
}

/** Local over distant: the near volume composes over the atmosphere behind it. */
export function composeOver(near, far) {
  return { L: near.L.map((l, c) => l + near.T[c] * far.L[c]), T: near.T.map((t, c) => t * far.T[c]) };
}
