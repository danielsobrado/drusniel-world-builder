import { settlementProfile } from '../../world/settlements/SettlementProfile.js';

const TAU = 2 * Math.PI;

// Match the published polar mesh's diagonal and chord, including the wrap at spoke zero.
export function sampleBackdrop(view, x, z) {
  const { radii, angularResolution: spokes, positions, colors, normals, biomes, forest, snow } = view;
  const dx = x - view.builtOriginX, dz = z - view.builtOriginZ;
  const step = TAU / spokes;
  const angle = (Math.atan2(dz, dx) + TAU) % TAU;
  const spoke = Math.floor(angle / step) % spokes;
  const radius = Math.hypot(dx, dz) * Math.cos(angle - (spoke + 0.5) * step) / Math.cos(step / 2);
  let lo = 0, hi = view.vista?.split ?? radii.length - 1;
  if (radius < radii[0] || radius > radii[hi]) return null;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (radius < radii[mid]) hi = mid;
    else lo = mid;
  }
  const a = lo * spokes + spoke, b = lo * spokes + (spoke + 1) % spokes;
  const c = a + spokes, d = b + spokes;
  const along = (dx * Math.cos(spoke * step) + dz * Math.sin(spoke * step));
  const across = (radius - along) / (1 - Math.cos(step));
  const t = (radius - radii[lo]) / (radii[hi] - radii[lo]);
  const v = across / radii[lo];
  const w = (across - (1 - t) * radii[lo]) / radii[hi];
  const [i, j, k, u0, u1, u2] = v + t <= 1
    ? [a, b, c, 1 - t - v, v, t] : [b, c, d, 1 - t, t - w, w];
  if (!biomes[i] || !biomes[j] || !biomes[k]) return null;
  const blend = (array, stride = 1, offset = 0) =>
    u0 * array[i * stride + offset] + u1 * array[j * stride + offset] + u2 * array[k * stride + offset];
  return { y: blend(positions, 3, 1), forest: blend(forest), snow: blend(snow),
    slope: 1 - Math.min(1, Math.abs(blend(normals, 3, 1))),
    rgb: [blend(colors, 3), blend(colors, 3, 1), blend(colors, 3, 2)] };
}

export function* regionalSamples(view, field, region, options, domains) {
  const { regionMeters: size, samplesPerSide: n } = options;
  const { x, z } = region.origin;
  const step = size / n, tile = view.worldStore.tileSize;
  const samples = [];
  if (field && domains.settlements.enabled) {
    const nearby = field.entriesNear(x / tile, -z / tile, Math.SQRT1_2 * size / tile);
    for (const { entry } of nearby) {
      const town = entry.settlement;
      // Too small to show from a region away.
      if (town.outpost) continue;
      const tx = town.cellX * tile, tz = -town.cellZ * tile;
      if (tx < x - size/2 || tx >= x + size/2 || tz < z - size/2 || tz >= z + size/2) continue;
      const ground = sampleBackdrop(view, tx, tz);
      if (!ground) continue;
      const { rank, radius, keep, chapel, walled, style, gatePost } = settlementProfile(town);
      samples.push({ kind: 'town', id: town.id, x: tx - x, z: tz - z, y: ground.y,
        snow: ground.snow, radius, rank, keep, chapel, walled, gate: Boolean(gatePost),
        tileRoof: style.topStyle === 'terracotta' });
      yield;
    }
  }
  const towns = samples.length;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    yield;
    const px = (i + 0.5) * step - size/2, pz = (j + 0.5) * step - size/2;
    const cellX = Math.floor((x + px)/tile), cellZ = Math.floor(-(z + pz)/tile);
    const { tileOverrides, heightOverrides } = view.worldStore;
    if (tileOverrides?.getAt(cellX, cellZ) === 0) continue;
    const ground = sampleBackdrop(view, x + px, z + pz);
    if (!ground) continue;
    const override = heightOverrides?.getAt(cellX, cellZ);
    if (Number.isFinite(override)) ground.y = override - view.heightBias;
    const kind = domains.geology.enabled && ground.slope >= options.cliffSlope ? 'cliff'
      : domains.canopy.enabled && ground.forest >= options.forestThreshold ? 'forest' : null;
    if (!kind) continue;
    let occupied = false;
    for (let t = 0; t < towns; t++) {
      if (Math.hypot(px - samples[t].x, pz - samples[t].z) < samples[t].radius + step/2) occupied = true;
    }
    if (!occupied) samples.push({ kind, ...ground, x: px, z: pz, radius: step/2 });
  }
  return samples;
}
