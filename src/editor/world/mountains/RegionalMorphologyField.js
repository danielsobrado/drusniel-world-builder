import { RegionalMorphologyIndex } from './RegionalMorphologyIndex.js';
import {
  decodeRegionalMorphologyTile,
  REGIONAL_MORPHOLOGY_ENCODING,
  validateEncodedMorphologyTile,
} from './RegionalMorphologyCodec.js';

/**
 * Runtime regional mountain morphology cache & bilinear sampler (M7 & M8).
 *
 * Wraps one or more baked `RegionalMorphologyData` tiles (e.g. 16 x 16 km @ 32 m)
 * and provides allocation-free overlap blending for both near terrain
 * (`sampleTerrainHeight`) and distant horizon terrain (`sampleMacroColumn`), as
 * well as downstream vegetation/material queries (`slope`, `curvature`,
 * `drainage`, `talus`).
 */

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function smoothstep(edge0, edge1, value) {
  if (edge1 <= edge0) return value >= edge1 ? 1 : 0;
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function bilinear(field, width, x0, z0, x1, z1, fx, fz) {
  const row0 = z0 * width;
  const row1 = z1 * width;
  const top = field[row0 + x0] * (1 - fx) + field[row0 + x1] * fx;
  const bottom = field[row1 + x0] * (1 - fx) + field[row1 + x1] * fx;
  return top * (1 - fz) + bottom * fz;
}

export class RegionalMorphologyField {
  /**
   * @param {Array<object>} [regions] baked regional morphology tiles
   * @param {object} [options]
   * @param {number} [options.edgeBlendMeters=256] feather width at outer region edges
   */
  constructor(regions = [], { edgeBlendMeters = 256, decodedRegionLimit = 4, blendMode = 'legacy-min' } = {}) {
    if (!Number.isSafeInteger(decodedRegionLimit) || decodedRegionLimit < 1) {
      throw new Error('Invalid decoded morphology region limit.');
    }
    if (!['legacy-min', 'separable-v1'].includes(blendMode)) throw new Error('Invalid regional morphology blend mode.');
    this.regions = [];
    this.index = null;
    this.blendMode = blendMode;
    this.decodedRegions = new Map();
    this.decodedRegionLimit = decodedRegionLimit;
    this.edgeBlendMeters = Math.max(0, Number(edgeBlendMeters) || 0);
    for (const region of regions) {
      this.addRegion(region);
    }
  }

  addRegion(region) {
    const encoded = region?.encoding === REGIONAL_MORPHOLOGY_ENCODING;
    if (encoded) validateEncodedMorphologyTile(region);
    if (!region || !Number.isSafeInteger(region.width) || !Number.isSafeInteger(region.height)
        || region.width < 2 || region.height < 2
        || !Number.isFinite(region.originX) || !Number.isFinite(region.originZ)
        || !Number.isFinite(region.spacingMeters) || region.spacingMeters <= 0
        || (!encoded && (region.elevation?.length !== region.width * region.height
          || ['slope', 'curvature', 'drainage', 'talus'].some((name) =>
            region[name] && region[name].length !== region.width * region.height)))) {
      throw new Error('RegionalMorphologyField requires valid baked morphology tile data.');
    }
    const maxX = region.originX + (region.width - 1) * region.spacingMeters;
    const maxZ = region.originZ + (region.height - 1) * region.spacingMeters;
    if (!Number.isFinite(maxX) || !Number.isFinite(maxZ) || maxX <= region.originX || maxZ <= region.originZ) {
      throw new Error('Invalid regional morphology tile extent.');
    }
    const sameBounds = (entry) => entry.originX === region.originX
      && entry.originZ === region.originZ && entry.maxX === maxX && entry.maxZ === maxZ
      && entry.spacingMeters === region.spacingMeters;
    const existing = this.regions.find(sameBounds);
    if (existing) {
      if (region.cacheKey && existing.cacheKey === region.cacheKey) return;
      throw new Error('Conflicting regional morphology tile at the same bounds.');
    }
    this.regions.push({ ...region, maxX, maxZ });
    this.regions.sort((a, b) => a.originX - b.originX || a.originZ - b.originZ
      || a.maxX - b.maxX || a.maxZ - b.maxZ || a.spacingMeters - b.spacingMeters);
    this.index = null;
  }

  hasRegions() {
    return this.regions.length > 0;
  }

  candidates(worldX, worldZ) {
    this.index ??= new RegionalMorphologyIndex(this.regions);
    return this.index.candidates(worldX, worldZ);
  }

  /** Finds the first canonically ordered region covering a position, or null. */
  regionAt(worldX, worldZ) {
    for (const region of this.candidates(worldX, worldZ)) {
      if (worldX >= region.originX && worldX <= region.maxX
          && worldZ >= region.originZ && worldZ <= region.maxZ) {
        return region;
      }
    }
    return null;
  }

  /**
   * Samples elevation, slope, curvature, drainage, and talus at `(worldX, worldZ)`
   * in world metres. Writes into `out` to avoid per-vertex allocations.
   */
  sample(worldX, worldZ, out = {
    valid: false,
    weight: 0,
    elevation: 0,
    slope: 0,
    curvature: 0,
    drainage: 0,
    talus: 0,
  }) {
    out.valid = false;
    out.weight = 0;
    out.elevation = 0;
    out.slope = 0;
    out.curvature = 0;
    out.drainage = 0;
    out.talus = 0;
    let total = 0;
    let edgeRegion = null;

    for (const region of this.candidates(worldX, worldZ)) {
      if (worldX < region.originX || worldX > region.maxX
          || worldZ < region.originZ || worldZ > region.maxZ) continue;
      out.valid = true;
      edgeRegion ??= region;
      const distanceX = Math.min(worldX - region.originX, region.maxX - worldX);
      const distanceZ = Math.min(worldZ - region.originZ, region.maxZ - worldZ);
      const weight = this.edgeBlendMeters === 0 ? 1 : this.blendMode === 'separable-v1'
        ? smoothstep(0, this.edgeBlendMeters, distanceX) * smoothstep(0, this.edgeBlendMeters, distanceZ)
        : smoothstep(0, this.edgeBlendMeters, Math.min(distanceX, distanceZ));
      if (weight <= 0) continue;
      this.accumulate(region, worldX, worldZ, weight, out);
      total += weight;
    }

    if (total > 0) {
      out.elevation /= total;
      out.slope /= total;
      out.curvature /= total;
      out.drainage /= total;
      out.talus /= total;
      out.weight = Math.min(1, total);
    } else if (edgeRegion) {
      this.accumulate(edgeRegion, worldX, worldZ, 1, out);
    }
    return out;
  }

  resolveFields(region) {
    if (region.encoding !== REGIONAL_MORPHOLOGY_ENCODING) return region;
    let fields = this.decodedRegions.get(region);
    if (fields) this.decodedRegions.delete(region);
    else fields = decodeRegionalMorphologyTile(region);
    this.decodedRegions.set(region, fields);
    while (this.decodedRegions.size > this.decodedRegionLimit) {
      this.decodedRegions.delete(this.decodedRegions.keys().next().value);
    }
    return fields;
  }

  accumulate(region, worldX, worldZ, weight, out) {
    const fields = this.resolveFields(region);
    const gx = clamp((worldX - region.originX) / region.spacingMeters, 0, region.width - 1);
    const gz = clamp((worldZ - region.originZ) / region.spacingMeters, 0, region.height - 1);
    const x0 = Math.floor(gx);
    const z0 = Math.floor(gz);
    const x1 = Math.min(region.width - 1, x0 + 1);
    const z1 = Math.min(region.height - 1, z0 + 1);
    const fx = gx - x0;
    const fz = gz - z0;
    out.elevation += weight * bilinear(fields.elevation, region.width, x0, z0, x1, z1, fx, fz);
    if (fields.slope) out.slope += weight * bilinear(fields.slope, region.width, x0, z0, x1, z1, fx, fz);
    if (fields.curvature) out.curvature += weight * bilinear(fields.curvature, region.width, x0, z0, x1, z1, fx, fz);
    if (fields.drainage) out.drainage += weight * bilinear(fields.drainage, region.width, x0, z0, x1, z1, fx, fz);
    if (fields.talus) out.talus += weight * bilinear(fields.talus, region.width, x0, z0, x1, z1, fx, fz);
  }
}
