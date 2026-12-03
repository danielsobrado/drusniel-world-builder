/**
 * Runtime regional mountain morphology cache & bilinear sampler (M7 & M8).
 *
 * Wraps one or more baked `RegionalMorphologyData` tiles (e.g. 16 x 16 km @ 32 m)
 * and provides zero-allocation, seam-free interpolation for both near terrain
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
  constructor(regions = [], { edgeBlendMeters = 256 } = {}) {
    this.regions = [];
    this.edgeBlendMeters = Math.max(0, Number(edgeBlendMeters) || 0);
    for (const region of regions) {
      this.addRegion(region);
    }
  }

  addRegion(region) {
    if (!region || !region.elevation || !(region.width > 1) || !(region.height > 1)
        || !(region.spacingMeters > 0)) {
      throw new Error('RegionalMorphologyField requires valid baked morphology tile data.');
    }
    const maxX = region.originX + (region.width - 1) * region.spacingMeters;
    const maxZ = region.originZ + (region.height - 1) * region.spacingMeters;
    this.regions.push({
      ...region,
      maxX,
      maxZ,
    });
  }

  hasRegions() {
    return this.regions.length > 0;
  }

  /** Finds the first region covering `(worldX, worldZ)` in metres, or null. */
  regionAt(worldX, worldZ) {
    for (let i = 0; i < this.regions.length; i += 1) {
      const region = this.regions[i];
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
    const region = this.regionAt(worldX, worldZ);
    if (!region) {
      out.valid = false;
      out.weight = 0;
      return out;
    }

    const gx = clamp((worldX - region.originX) / region.spacingMeters, 0, region.width - 1);
    const gz = clamp((worldZ - region.originZ) / region.spacingMeters, 0, region.height - 1);
    const x0 = Math.floor(gx);
    const z0 = Math.floor(gz);
    const x1 = Math.min(region.width - 1, x0 + 1);
    const z1 = Math.min(region.height - 1, z0 + 1);
    const fx = gx - x0;
    const fz = gz - z0;

    let weight = 1;
    if (this.edgeBlendMeters > 0) {
      const edgeDist = Math.min(
        worldX - region.originX,
        region.maxX - worldX,
        worldZ - region.originZ,
        region.maxZ - worldZ,
      );
      weight = smoothstep(0, this.edgeBlendMeters, edgeDist);
    }

    out.valid = true;
    out.weight = weight;
    out.elevation = bilinear(region.elevation, region.width, x0, z0, x1, z1, fx, fz);
    out.slope = region.slope ? bilinear(region.slope, region.width, x0, z0, x1, z1, fx, fz) : 0;
    out.curvature = region.curvature ? bilinear(region.curvature, region.width, x0, z0, x1, z1, fx, fz) : 0;
    out.drainage = region.drainage ? bilinear(region.drainage, region.width, x0, z0, x1, z1, fx, fz) : 0;
    out.talus = region.talus ? bilinear(region.talus, region.width, x0, z0, x1, z1, fx, fz) : 0;
    return out;
  }
}
