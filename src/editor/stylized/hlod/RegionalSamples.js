import { backdropTriangle } from '../../world/BackdropSurface.js';
import { settlementProfile } from '../../world/settlements/SettlementProfile.js';

/** What the published backdrop shows at a canonical point; null over water, its hole and the refined rows. */
export function sampleBackdrop(view, x, z) {
  const triangle = backdropTriangle(view, x, z);
  if (!triangle) return null;
  const { positions, colors, normals, biomes, forest, snow } = view;
  const { i, j, k, u0, u1, u2 } = triangle;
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
