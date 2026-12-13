/**
 * Hydrological drainage-network extraction, stream-power fluvial erosion,
 * and thermal talus erosion on a 2D regional elevation grid (M4 & M5).
 *
 * Designed to run offline or in a worker at regional scale (e.g. 512x512 @ 32 m),
 * producing hydrologically connected valleys, tributaries, scree aprons, and
 * derived slope/curvature/drainage maps.
 */

const DX = [-1, 0, 1, -1, 1, -1, 0, 1];
const DZ = [-1, -1, -1, 0, 0, 1, 1, 1];
const DIST_FACTOR = [Math.SQRT2, 1, Math.SQRT2, 1, 1, Math.SQRT2, 1, Math.SQRT2];

function createDrainageWorkspace(length) {
  return {
    receiver: new Int32Array(length).fill(-1),
    receiverSlope: new Float32Array(length),
    order: new Int32Array(length),
    area: new Float32Array(length).fill(1),
  };
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

/**
 * Computes D8 steepest-descent receivers, local slopes, and upstream drainage
 * area (in cell units). Cells on the grid border or marked in `riverMask` act
 * as drainage outlets so imported Azgaar rivers stay preserved.
 */
export function computeDrainageNetwork(heights, width, height, spacingMeters, riverMask = null, workspace = null) {
  const length = width * height;
  const { receiver, receiverSlope, order, area } = workspace ?? createDrainageWorkspace(length);
  if (workspace) {
    receiver.fill(-1);
    receiverSlope.fill(0);
    area.fill(1);
  }

  for (let z = 0; z < height; z += 1) {
    const row = z * width;
    const isBorderZ = z === 0 || z === height - 1;
    for (let x = 0; x < width; x += 1) {
      const idx = row + x;
      order[idx] = idx;
      if (isBorderZ || x === 0 || x === width - 1) continue;
      if (riverMask && riverMask[idx] === 2) continue; // pinned river outlet

      const h = heights[idx];
      let bestSlope = 0;
      let bestNeighbor = -1;
      for (let k = 0; k < 8; k += 1) {
        const nIdx = idx + DZ[k] * width + DX[k];
        const drop = h - heights[nIdx];
        if (drop <= 0) continue;
        const slope = drop / (spacingMeters * DIST_FACTOR[k]);
        // Slight preference for draining into existing river cells so tributaries connect cleanly.
        const riverBias = riverMask && riverMask[nIdx] ? 1.12 : 1;
        if (slope * riverBias > bestSlope) {
          bestSlope = slope * riverBias;
          bestNeighbor = nIdx;
        }
      }
      receiver[idx] = bestNeighbor;
      receiverSlope[idx] = bestNeighbor >= 0
        ? (h - heights[bestNeighbor]) / (spacingMeters * (
          Math.abs((bestNeighbor % width) - x) + Math.abs(((bestNeighbor / width) | 0) - z) === 2
            ? Math.SQRT2
            : 1
        ))
        : 0;
    }
  }

  // Sort highest to lowest so upstream area accumulates in one linear pass.
  order.sort((a, b) => heights[b] - heights[a]);
  for (let i = 0; i < length; i += 1) {
    const idx = order[i];
    const target = receiver[idx];
    if (target >= 0) {
      area[target] += area[idx];
    }
  }

  return { receiver, receiverSlope, area, order };
}

/**
 * Iterative stream-power fluvial erosion:
 *   dh = -K * (A ^ m) * (S ^ n) * geologicalResistance
 * Unconditionally stable because each cell's incision is clamped to stay above
 * its steepest-descent receiver. Optionally applies U-shaped glacial valley
 * widening (`valleyUShape`) and sedimentary strata terracing (`terraceStrength`).
 */
export function applyStreamPowerErosion(
  heights,
  width,
  height,
  spacingMeters,
  profile,
  {
    iterations = 8,
    riverMask = null,
    pinnedMask = null,
    upliftMask = null,
    catchmentPrior = null,
    catchmentIncisionGain = 0,
    reuseDrainageWorkspace = false,
  } = {},
) {
  const length = width * height;
  const erodibility = profile.fluvialErodibility ?? 0.45;
  const areaExp = profile.areaExponent ?? 0.45;
  const slopeExp = profile.slopeExponent ?? 1.0;
  const terraceStrength = profile.terraceStrength ?? 0;
  const valleyUShape = profile.valleyUShape ?? 0;
  const valleyWidthFactor = profile.valleyWidthFactor ?? 0.5;
  const next = new Float32Array(length);
  const workspace = reuseDrainageWorkspace ? createDrainageWorkspace(length) : null;

  for (let iter = 0; iter < iterations; iter += 1) {
    const { receiver, receiverSlope, area } = computeDrainageNetwork(
      heights,
      width,
      height,
      spacingMeters,
      riverMask,
      workspace,
    );
    next.set(heights);
    const stepScale = (erodibility * spacingMeters * 0.28) / Math.max(1, Math.sqrt(iterations));

    for (let i = 0; i < length; i += 1) {
      const target = receiver[i];
      if (target < 0) continue;
      if (riverMask?.[i] === 2 || pinnedMask?.[i]) continue;

      const h = heights[i];
      const targetH = heights[target];
      const maxDrop = Math.max(0, h - targetH - 0.05);
      if (maxDrop <= 0) continue;

      const s = receiverSlope[i];
      const a = area[i];
      // Sedimentary strata modulate rock resistance for desert cliffs & mesas.
      let resistance = 1;
      if (terraceStrength > 0.01) {
        const band = Math.sin((h / 65) * Math.PI * 2);
        resistance = 1 - terraceStrength * 0.55 * clamp(band, 0, 1);
      }
      const localWeight = upliftMask ? (0.35 + 0.65 * upliftMask[i]) : 1;
      // Coarse contributing area guides established local channels; it is not added
      // to local cell counts, which would double-count rainfall.
      const convergence = clamp((a - 1) / 8, 0, 1);
      const catchmentGain = catchmentPrior
        ? 1 + catchmentIncisionGain * catchmentPrior[i] * convergence * (upliftMask?.[i] ?? 1)
        : 1;
      const incision = stepScale * (a ** areaExp) * (s ** slopeExp) * resistance * localWeight * catchmentGain;
      next[i] = h - Math.min(maxDrop * 0.72, incision);
    }

    // Glacial / wide-valley lateral broadening along high-discharge trunk valleys.
    if (valleyUShape > 0.05 && iter % 2 === 1) {
      const uGain = valleyUShape * valleyWidthFactor * 0.32;
      for (let z = 1; z < height - 1; z += 1) {
        const row = z * width;
        for (let x = 1; x < width - 1; x += 1) {
          const idx = row + x;
          if (area[idx] < 18) continue;
          const floorH = next[idx];
          for (let k = 0; k < 8; k += 1) {
            const nIdx = idx + DZ[k] * width + DX[k];
            if (riverMask?.[nIdx] === 2 || pinnedMask?.[nIdx]) continue;
            if (next[nIdx] > floorH) {
              next[nIdx] -= (next[nIdx] - floorH) * uGain;
            }
          }
        }
      }
    }

    heights.set(next);
  }

  return computeDrainageNetwork(heights, width, height, spacingMeters, riverMask, workspace);
}

/**
 * Thermal erosion (talus relaxation): moves material from slopes exceeding
 * `talusSlope` down to lower neighbors, creating realistic foothills and
 * recording deposited scree depth in `talusOut`.
 */
export function applyThermalErosion(
  heights,
  talusOut,
  width,
  height,
  spacingMeters,
  {
    talusSlope = 0.75,
    strength = 0.4,
    iterations = 10,
    riverMask = null,
    pinnedMask = null,
  } = {},
) {
  const length = width * height;
  const maxStep = talusSlope * spacingMeters;
  const delta = new Float32Array(length);
  const transferRate = clamp(strength * 0.45, 0, 0.45);
  if (transferRate === 0 || iterations === 0) return;

  for (let iter = 0; iter < iterations; iter += 1) {
    delta.fill(0);
    for (let z = 1; z < height - 1; z += 1) {
      const row = z * width;
      for (let x = 1; x < width - 1; x += 1) {
        const idx = row + x;
        if (riverMask?.[idx] === 2 || pinnedMask?.[idx]) continue;
        const h = heights[idx];
        let maxExcess = 0;
        let sumExcess = 0;
        for (let k = 0; k < 8; k += 1) {
          const nIdx = idx + DZ[k] * width + DX[k];
          if (riverMask?.[nIdx] === 2 || pinnedMask?.[nIdx]) continue;
          const excess = (h - heights[nIdx]) - maxStep * DIST_FACTOR[k];
          if (excess > 0) {
            if (excess > maxExcess) maxExcess = excess;
            sumExcess += excess;
          }
        }
        if (sumExcess <= 0) continue;
        const moved = maxExcess * transferRate;
        delta[idx] -= moved;
        for (let k = 0; k < 8; k += 1) {
          const nIdx = idx + DZ[k] * width + DX[k];
          if (riverMask?.[nIdx] === 2 || pinnedMask?.[nIdx]) continue;
          const excess = (h - heights[nIdx]) - maxStep * DIST_FACTOR[k];
          if (excess > 0) {
            const deposit = moved * (excess / sumExcess);
            delta[nIdx] += deposit;
            if (talusOut) talusOut[nIdx] += deposit;
          }
        }
      }
    }
    for (let i = 0; i < length; i += 1) {
      heights[i] += delta[i];
    }
  }
}

/**
 * Derives surface slope (rise/run) and Laplacian curvature (positive on ridges
 * and summits, negative in valleys and ravines) from a baked elevation grid.
 */
export function computeSlopeAndCurvature(heights, width, height, spacingMeters) {
  const length = width * height;
  const slope = new Float32Array(length);
  const curvature = new Float32Array(length);
  const inv2d = 1 / (2 * spacingMeters);
  const invd2 = 1 / (spacingMeters * spacingMeters);

  for (let z = 0; z < height; z += 1) {
    const zm = Math.max(0, z - 1);
    const zp = Math.min(height - 1, z + 1);
    const row = z * width;
    for (let x = 0; x < width; x += 1) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(width - 1, x + 1);
      const idx = row + x;
      const c = heights[idx];
      const l = heights[row + xm];
      const r = heights[row + xp];
      const u = heights[zm * width + x];
      const d = heights[zp * width + x];
      const gx = (r - l) * inv2d;
      const gz = (d - u) * inv2d;
      slope[idx] = Math.hypot(gx, gz);
      // Positive = convex crest/ridge, negative = concave valley/gully.
      curvature[idx] = -((l + r + u + d - 4 * c) * invd2) * spacingMeters;
    }
  }

  return { slope, curvature };
}
