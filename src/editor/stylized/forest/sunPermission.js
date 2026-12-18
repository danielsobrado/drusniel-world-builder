/**
 * V02 direct-sun permission: where a crown gap may let the sun through, proven open rather
 * than inferred from canopy. A texel is 255 only when its canopy is known, every solid caster
 * near it is known, and neither a caster nor the terrain blocks any sun direction of the
 * current 2° azimuth/elevation bin from its floor point. Anything unknown is 0, and 0 means
 * the raw solid shadow: no breakup, no transmission. Pure; the WSC job supplies the data.
 *
 * A receiver above the floor reads permission at its sun-projected floor point, which lies on
 * its own sun ray, so certifying the ray from the floor up certifies the receiver too.
 */
const DEG = Math.PI / 180;

/**
 * The current bin: its key, the direction toward the sun at its centre, its lowest elevation
 * and the half-angle of its diagonal. A caster or a hill that blocks any direction of the bin
 * lies within that half-angle of the centre ray, so inflating by distance × tan(halfAngle)
 * covers the whole bin, not just sampled rays.
 */
export function sunBin({ azimuthDegrees, elevationDegrees, binDegrees }) {
  const az0 = Math.floor(azimuthDegrees / binDegrees) * binDegrees;
  const el0 = Math.floor(elevationDegrees / binDegrees) * binDegrees;
  const direction = (az, el) => [Math.cos(el * DEG) * Math.sin(az * DEG), Math.sin(el * DEG), Math.cos(el * DEG) * Math.cos(az * DEG)];
  const centreEl = Math.max(0.5, el0 + binDegrees / 2);
  return {
    key: `${az0}:${el0}`,
    centre: direction(az0 + binDegrees / 2, centreEl),
    lowest: direction(az0 + binDegrees / 2, Math.max(0.5, el0)),
    spread: Math.tan(binDegrees * Math.SQRT1_2 * DEG),
  };
}

/** Sun direction (toward the sun) → azimuth/elevation degrees matching `sunBinDirections`. */
export function sunAngles([x, y, z]) {
  const length = Math.hypot(x, y, z) || 1;
  return { azimuthDegrees: ((Math.atan2(x, z) / DEG) + 360) % 360, elevationDegrees: Math.asin(y / length) / DEG };
}

/** Ray from `origin` along `dir` (t ≥ 0) against an axis-aligned box inflated by `pad` metres. */
export function rayHitsBox(origin, dir, box, pad) {
  let near = 0, far = Infinity;
  const lo = [box.minX - pad, box.minY - pad, box.minZ - pad], hi = [box.maxX + pad, box.maxY + pad, box.maxZ + pad];
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(dir[axis]) < 1e-9) {
      if (origin[axis] < lo[axis] || origin[axis] > hi[axis]) return false;
      continue;
    }
    let t0 = (lo[axis] - origin[axis]) / dir[axis], t1 = (hi[axis] - origin[axis]) / dir[axis];
    if (t0 > t1) [t0, t1] = [t1, t0];
    near = Math.max(near, t0); far = Math.min(far, t1);
    if (near > far) return false;
  }
  return true;
}

/**
 * Terrain along the ray: blocked or unknown is false. `terrainUpper(x, z, radius)` is an upper
 * bound on the terrain within `radius` of (x, z) (NaN where any of it is not resident); past
 * `maxTerrain` nothing can rise above the ray, so the march stops. Pass the bin's lowest ray.
 */
export function terrainClear(origin, dir, { terrainUpper, maxTerrain, stepMetres, spread = 0 }) {
  const horizontal = Math.hypot(dir[0], dir[2]);
  if (horizontal < 1e-6) return true;
  const rise = dir[1] / horizontal;
  const reach = (maxTerrain - origin[1]) / rise;
  for (let d = stepMetres; d <= reach + stepMetres; d += stepMetres) {
    const x = origin[0] + dir[0] / horizontal * d, z = origin[2] + dir[2] / horizontal * d;
    // An upper bound over every point the bin's rays can cross at this distance.
    const upper = terrainUpper(x, z, d * spread + stepMetres * 0.5);
    if (!Number.isFinite(upper)) return false;
    if (upper >= origin[1] + rise * d) return false;
  }
  return true;
}

/**
 * `bin` comes from `sunBin`. Fills `out` (one byte per texel, row-major from `originX`, `originZ`) for rows
 * [rowStart, rowEnd). Returns the count of certified texels.
 *
 * @param {object} input
 * @param {(ix: number, iz: number) => number} input.floorHeight floor height, NaN where invalid
 * @param {(ix: number, iz: number) => boolean} input.canopyKnown
 * @param {null | Array<{minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number}>} input.casters
 *   every solid caster that can project into the window, or null when that is not known
 */
export function certifySunPermission(out, {
  resolution, originX, originZ, step, floorHeight, canopyKnown, casters, bin,
  terrainUpper, maxTerrain, marginMetres, rayStepMetres = 4, rowStart = 0, rowEnd = resolution,
}) {
  let certified = 0;
  for (let iz = rowStart; iz < rowEnd; iz++) {
    for (let ix = 0; ix < resolution; ix++) {
      const index = iz * resolution + ix;
      const h = floorHeight(ix, iz);
      let open = casters !== null && Number.isFinite(h) && canopyKnown(ix, iz);
      const origin = [originX + (ix + 0.5) * step, h, originZ + (iz + 0.5) * step];
      if (open) {
        for (const box of casters) {
          const far = Math.hypot(Math.max(Math.abs(box.minX - origin[0]), Math.abs(box.maxX - origin[0])),
            Math.max(Math.abs(box.minY - origin[1]), Math.abs(box.maxY - origin[1])),
            Math.max(Math.abs(box.minZ - origin[2]), Math.abs(box.maxZ - origin[2])));
          if (rayHitsBox(origin, bin.centre, box, marginMetres + far * bin.spread)) { open = false; break; }
        }
      }
      if (open) open = terrainClear(origin, bin.lowest, { terrainUpper, maxTerrain, stepMetres: rayStepMetres, spread: bin.spread });
      out[index] = open ? 255 : 0;
      if (open) certified++;
    }
  }
  return certified;
}
