import { Vector3 } from 'three/webgpu';

const normal = new Vector3();
const channels = ['r', 'g', 'b'];

export function cavityLight(view, index, ring, spoke) {
  const { angularResolution: n, pendingHeights: heights, radii, vistaConfig } = view;
  const left = index + (spoke ? -1 : n - 1);
  const right = index + (spoke === n - 1 ? 1 - n : 1);
  const depression = (heights[left] + heights[right]) * 0.5 - heights[index];
  const span = 2 * Math.PI * radii[ring] / n;
  return 1 - vistaConfig.cavityStrength * Math.min(1, Math.max(0, depression / span));
}

function midpoint(view, job, a, b) {
  const { pendingPositions: p, pendingColors: colors, pendingNormals: normals } = view;
  const index = view.radialResolution * view.angularResolution + view.vista.added;
  const offset = index * 3;
  const x = p[offset] = (p[a * 3] + p[b * 3]) * 0.5;
  const z = p[offset + 2] = (p[a * 3 + 2] + p[b * 3 + 2]) * 0.5;
  const cx = Math.floor((x + job.originX) / view.worldStore.tileSize);
  const cz = Math.floor(-(z + job.originZ) / view.worldStore.tileSize);
  // Height and biome only. Extra silhouette vertices never request a road or a town plan.
  const base = job.relief.sampleMacroColumn(cx, cz);
  const { height, tileId } = job.relief.sample(cx, cz, base);
  p[offset + 1] = height - view.heightBias;
  view.pendingLift[index] = height - base.height;
  job.tileIds[index] = tileId;
  view.pendingSnow[index] = Math.max(view.snowBiomeCover[tileId] ?? 0,
    Math.min(1, Math.max(0, (height - view.snowLine) / view.snowFade)));
  view.pendingIce[index] = view.glacierCover[tileId] ?? 0;
  const span = Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 2] - p[b * 3 + 2]);
  const relief = (height - (job.heights[a] + job.heights[b]) * 0.5) / span;
  const cavity = 1 - view.vistaConfig.cavityStrength * Math.min(1, Math.max(0, -relief));
  const rock = Math.min(1, Math.max(0, (Math.abs(relief) * 2 - view.rockSlopeStart)
    / (view.rockSlopeFull - view.rockSlopeStart)));
  for (let k = 0; k < 3; k++) {
    const average = (colors[a * 3 + k] + colors[b * 3 + k]) * 0.5;
    colors[offset + k] = (average + (view.rockColor[channels[k]] - average) * rock) * cavity;
    normal.setComponent(k, normals[a * 3 + k] + normals[b * 3 + k]);
  }
  normal.normalize().toArray(normals, offset);
}

/** Estimate change in elevation angle from the ring centre, without camera-driven retessellation. */
export function refineVistaRing(view, job, ring, start, end) {
  const { angularResolution: n, vista, vistaConfig } = view;
  const threshold = vistaConfig.refineMilliradians * view.radii[ring] / 1000;
  const row = ring * n;
  const h = job.heights;
  for (let s = start; s < end; s++) {
    const a = row + s, b = row + (s + 1) % n;
    const left = row + (s + n - 1) % n, right = row + (s + 2) % n;
    const delta = h[b] - h[a];
    const change = Math.max(Math.abs(delta), Math.abs(delta - h[a] + h[left]),
      Math.abs(h[right] - h[b] - delta));
    let index = 0;
    if (change >= threshold && Math.max(h[a], h[b]) > view.generator.seaLevel) {
      index = view.radialResolution * n + vista.added;
      midpoint(view, job, a, b);
      vista.added++;
    }
    vista.append(view, ring, s, index);
  }
}
