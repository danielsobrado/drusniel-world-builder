import { AZGAAR_LAND_HEIGHT } from '../AzgaarElevation.js';
import { valueNoise } from '../valueNoise2d.js';

const saturate = x => Math.max(0, Math.min(1, x));
function ease(x) {
  const t = saturate(x);
  return t * t * (3 - 2 * t);
}

function dunes(x, z, seed, config) {
  const scale = config.duneSpacingMeters;
  const warp = valueNoise(x / scale, z / scale, seed + 7);
  const phase = (0.8 * x + 0.6 * z) / scale + 0.24 * warp;
  const t = phase - Math.floor(phase);
  const crest = t < 0.72 ? ease(t / 0.72) : ease((1 - t) / 0.28);
  return config.duneHeightMeters * crest * (0.72 + 0.28 * warp);
}

function skyline(profile, x, z, seed, config, climate, elevation) {
  const u = x / config.rangeSpacingMeters, v = z / config.rangeSpacingMeters;
  const warp = valueNoise(u, v, seed);
  const foothills = 0.5 + 0.5 * valueNoise(u * 3, v * 3, seed + 1);
  const ridge = 1 - Math.abs(Math.sin(Math.PI * (u * 0.63 + v * 0.78 + warp * 0.55)));
  const crest = ridge * (0.4 + foothills);
  const landmark = ease((valueNoise(u * 2, v * 2, seed + 2) - 0.56) / 0.32);
  const height = config.landmarkHeightMeters;
  const wet = climate.valid ? climate.moisture : 0.5;
  const cold = climate.valid ? saturate(-climate.temperature) : 0;
  let shape;
  switch (profile) {
    case 'dunes': return dunes(x, z, seed, config) + height * landmark * 0.55;
    case 'badlands': shape = 0.65 * ease((foothills - 0.4) * 7) + landmark; break;
    case 'plateau': shape = 0.42 * ease(warp + 0.55) + 0.32 * crest + landmark; break;
    case 'glacier': shape = 0.35 + 2.2 * crest + 0.55 * ease(warp * 4) + landmark; break;
    case 'alpine': shape = (2.1 + cold) * crest + foothills + landmark; break;
    case 'rainforest': shape = (0.8 + wet) * crest + foothills * 0.6 + landmark; break;
    case 'forest': shape = (0.35 + wet * 0.3) * foothills + 0.25 * crest + landmark * 0.4; break;
    default: shape = 0.3 * foothills + 0.15 * crest + landmark * 0.3;
  }
  return height * shape + elevation * 0.22 * crest;
}

/** All samples are in canonical cells. No camera, origin, frame or mutable RNG enters the relief. */
export class VistaRelief {
  constructor(generator, tileSize, config) {
    this.generator = generator;
    this.tileSize = tileSize;
    this.config = config;
    this.climate = {};
    this.profiles = { ...config.profiles };
    for (const id of generator.source.terrain.canyonBiomes ?? []) {
      const tile = generator.biomeBySourceId.get(id)?.tileId;
      if (tile) this.profiles[tile] = 'badlands';
    }
  }

  // No trail grades, settlement plans or water distance blocks for a horizon vertex.
  sampleMacroColumn(cx, cz) {
    const g = this.generator;
    const height = g.sampleMacroHeight(cx, cz);
    if (!g.isInside(cx, cz)) return { height, tileId: 0 };
    const lake = g.lakeBodies?.levelAt(cx, cz);
    if (lake != null) return { height: lake, tileId: 0 };
    if (g.sampleRawHeight(cx, cz) < AZGAAR_LAND_HEIGHT || g.isRiver(cx, cz)) return { height, tileId: 0 };
    return { height, tileId: g.sampleBiome(cx, cz) ?? 0 };
  }

  sample(cx, cz, base) {
    const { generator: g, config, tileSize } = this;
    const x = cx * tileSize, z = cz * tileSize;
    if (g.isInside(cx, cz)) {
      const profile = this.profiles[base.tileId];
      if ((profile !== 'dunes' && profile !== 'badlands') || !g.isDryLand(cx, cz)) return base;
      const weight = ease((base.height - g.seaLevel) / Math.max(1, config.duneHeightMeters))
        * (1 - ease(base.height / config.alpineStartMeters));
      return { tileId: base.tileId, height: base.height + weight * dunes(x, z, g.seed, config) };
    }
    const b = g.source.bounds;
    const ax = Math.max(b.minCellX, Math.min(cx, b.minCellX + b.widthCells - 1));
    const az = Math.max(b.minCellZ, Math.min(cz, b.minCellZ + b.heightCells - 1));
    const depth = Math.hypot(cx - ax, cz - az) * tileSize;
    if (depth >= config.borderDepthMeters || !g.isDryLand(ax, az)) return base;
    const tileId = g.sampleBiome(ax, az);
    if (!tileId) return base;
    const edge = g.sampleMacroHeight(ax, az);
    if (edge <= g.seaLevel) return base;
    const mix = ease(depth / config.borderBlendMeters)
      * ease((config.borderDepthMeters - depth) / config.borderBlendMeters);
    const climate = g.sampleEnvironmentClimate(ax, az, this.climate);
    let profile = this.profiles[tileId] ?? 'hills';
    if (edge > config.alpineStartMeters && profile !== 'glacier') profile = 'alpine';
    const relief = skyline(profile, x, z, g.seed, config, climate, edge);
    const continuation = edge * (1 - 0.48 * ease(depth / config.rangeSpacingMeters)) + relief;
    return { tileId, height: base.height + (continuation - base.height) * mix };
  }
}
