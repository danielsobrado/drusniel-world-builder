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
export function sunBin({ azimuthDegrees, elevationDegrees, binDegrees }, previous = null) {
  const az0 = Math.floor(azimuthDegrees / binDegrees) * binDegrees;
  const el0 = Math.floor(elevationDegrees / binDegrees) * binDegrees;
  if (previous && previous.az0 === az0 && previous.el0 === el0 && previous.binDegrees === binDegrees) return previous;
  const direction = (az, el) => [Math.cos(el * DEG) * Math.sin(az * DEG), Math.sin(el * DEG), Math.cos(el * DEG) * Math.cos(az * DEG)];
  const centreEl = Math.max(0.5, el0 + binDegrees / 2);
  const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([u, v]) => direction(az0 + u * binDegrees, Math.max(0.5, el0 + v * binDegrees)));
  return {
    az0, el0, binDegrees, key: `${az0}:${el0}`,
    corners,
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
export function terrainClear(origin, dir, { terrainUpper, maxTerrain, stepMetres, spread = 0, clearStart }) {
  if (!Number.isFinite(maxTerrain) || !(stepMetres > 0) || !(dir[1] > 0)) return false;
  const horizontal = Math.hypot(dir[0], dir[2]);
  if (horizontal === 0) return true;
  const rise = dir[1] / horizontal;
  const reach = (maxTerrain - origin[1]) / rise;
  if (!Number.isFinite(reach)) return false;
  // Bound each complete interval against its lowest ray height, including the first half step.
  for (let start = 0; start <= Math.max(0, reach); start += stepMetres) {
    const end = start + stepMetres;
    if (!start && clearStart?.(origin, rise, end)) continue;
    const d = start + stepMetres * 0.5;
    const x = origin[0] + dir[0] / horizontal * d, z = origin[2] + dir[2] / horizontal * d;
    const upper = terrainUpper(x, z, end * spread + stepMetres * 0.5);
    if (!Number.isFinite(upper)) return false;
    if (start ? upper >= origin[1] + rise * start : upper > origin[1]) return false;
  }
  return true;
}

/**
 * Marks (1) every texel a solid caster's shadow can reach on a floor no lower than `floorMin`,
 * for any sun direction of the bin. Each box is grown by `marginMetres` and half a texel and
 * swept down-sun from itself to where its top meets `floorMin`, once per bin corner; the arc
 * between corners bulges by at most the sweep length × the bin's spread, which is padded too.
 * Row by row, so a forest of thin trunks marks thin strips, not their bounding squares.
 * Returns the count of marked texels.
 */
export function rasterizeCasterShadows(blocked, { resolution, originX, originZ, step, casters, bin, floorMin, marginMetres }, start = 0, end = casters.length) {
  let marked = 0;
  for (let i = start; i < end; i++) {
    const box = casters[i];
    const drop = box.maxY - floorMin;
    if (!(drop > 0)) continue;
    for (const dir of bin.corners) {
      const lx = -dir[0] / dir[1] * drop, lz = -dir[2] / dir[1] * drop;
      const pad = marginMetres + step * 0.5 + Math.hypot(lx, lz) * bin.spread;
      const x0 = box.minX - pad, x1 = box.maxX + pad, z0 = box.minZ - pad, z1 = box.maxZ + pad;
      const rowLo = Math.max(0, Math.floor((Math.min(z0, z0 + lz) - originZ) / step - 0.5));
      const rowHi = Math.min(resolution - 1, Math.ceil((Math.max(z1, z1 + lz) - originZ) / step - 0.5));
      for (let iz = rowLo; iz <= rowHi; iz++) {
        const zc = originZ + (iz + 0.5) * step;
        let t0, t1;
        if (Math.abs(lz) < 1e-9) {
          if (zc < z0 || zc > z1) continue;
          t0 = 0; t1 = 1;
        } else {
          const a = (zc - z1) / lz, b = (zc - z0) / lz;
          t0 = Math.max(0, Math.min(a, b)); t1 = Math.min(1, Math.max(a, b));
          if (t0 > t1) continue;
        }
        const xa = lx >= 0 ? x0 + t0 * lx : x0 + t1 * lx;
        const xb = lx >= 0 ? x1 + t1 * lx : x1 + t0 * lx;
        const colLo = Math.max(0, Math.ceil((xa - originX) / step - 0.5));
        const colHi = Math.min(resolution - 1, Math.floor((xb - originX) / step - 0.5));
        for (let ix = colLo; ix <= colHi; ix++) {
          const index = iz * resolution + ix;
          if (!blocked[index]) { blocked[index] = 1; marked++; }
        }
      }
    }
  }
  return marked;
}

/**
 * Fills `out` (one byte per texel, row-major from `originX`, `originZ`) for rows
 * [rowStart, rowEnd): 255 where the floor is known, the canopy is known, no caster shadow
 * reaches (`blocked`, from `rasterizeCasterShadows`; null when the casters are not known) and
 * the terrain stays below the bin's lowest ray; else 0. Returns the count of certified texels.
 *
 * @param {object} input
 * @param {(ix: number, iz: number) => number} input.floorHeight floor height, NaN where invalid
 * @param {(ix: number, iz: number) => boolean} input.canopyKnown
 * @param {Uint8Array|null} input.blocked
 */
export function certifySunPermission(out, {
  resolution, originX, originZ, step, floorHeight, canopyKnown, blocked, bin,
  terrainUpper, maxTerrain, clearStart, rayStepMetres = 4, rowStart = 0, rowEnd = resolution,
}) {
  let certified = 0;
  for (let iz = rowStart; iz < rowEnd; iz++) {
    for (let ix = 0; ix < resolution; ix++) {
      const index = iz * resolution + ix;
      const h = floorHeight(ix, iz);
      let open = blocked !== null && !blocked[index] && Number.isFinite(h) && canopyKnown(ix, iz);
      if (open) {
        const origin = [originX + (ix + 0.5) * step, h, originZ + (iz + 0.5) * step];
        open = terrainClear(origin, bin.lowest, { terrainUpper, maxTerrain, clearStart, stepMetres: rayStepMetres, spread: bin.spread });
      }
      out[index] = open ? 255 : 0;
      if (open) certified++;
    }
  }
  return certified;
}
