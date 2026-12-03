/**
 * Canonical Azgaar elevation mapping and import-time macro slope relaxation.
 *
 * Uses Azgaar's own height model, `(h - 18) ** heightExponent` metres, offset
 * so coast (`h === 20`) sits cleanly at 0 m and scaled by `elevationScale`
 * (from `config/world-scale.yaml`). Worlds saved before Phase 2 that only carry
 * `verticalExaggeration` / `reliefExponent` keep their legacy curve.
 */

export const AZGAAR_LAND_HEIGHT = 20;
export const AZGAAR_ELEVATION_BASE = 18;
export const DEFAULT_AZGAAR_HEIGHT_EXPONENT = 2;

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function resolvePositive(value, fallback) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

/** Whether a macro terrain block uses the Phase 2 Azgaar elevation curve. */
export function usesAzgaarElevationCurve(terrain) {
  return Number.isFinite(terrain?.elevationScale) && terrain.elevationScale > 0;
}

/** Land elevation in metres under Azgaar's power curve, 0 m at coast (h = 20). */
export function azgaarLandHeightMeters(
  rawHeight,
  heightExponent = DEFAULT_AZGAAR_HEIGHT_EXPONENT,
  elevationScale = 1,
) {
  if (rawHeight <= AZGAAR_LAND_HEIGHT) return 0;
  const exponent = resolvePositive(heightExponent, DEFAULT_AZGAAR_HEIGHT_EXPONENT);
  const scale = resolvePositive(elevationScale, 1);
  const seaOffset = (AZGAAR_LAND_HEIGHT - AZGAAR_ELEVATION_BASE) ** exponent;
  const rawMeters = ((rawHeight - AZGAAR_ELEVATION_BASE) ** exponent) - seaOffset;
  return Math.max(0, rawMeters) * scale;
}

/** Inverse of `azgaarLandHeightMeters` for land heights >= 0 m. */
export function metersToAzgaarRawHeight(
  heightMeters,
  heightExponent = DEFAULT_AZGAAR_HEIGHT_EXPONENT,
  elevationScale = 1,
) {
  if (!(heightMeters > 0)) return AZGAAR_LAND_HEIGHT;
  const exponent = resolvePositive(heightExponent, DEFAULT_AZGAAR_HEIGHT_EXPONENT);
  const scale = resolvePositive(elevationScale, 1);
  const seaOffset = (AZGAAR_LAND_HEIGHT - AZGAAR_ELEVATION_BASE) ** exponent;
  const raw = AZGAAR_ELEVATION_BASE + ((heightMeters / scale) + seaOffset) ** (1 / exponent);
  return clamp(Math.round(raw), AZGAAR_LAND_HEIGHT, 100);
}

/**
 * Normalized 0..1 land relief fraction for ridges, snow, and ruggedness.
 * Coast is 0, highest Azgaar peak (raw = 100) is 1.
 */
export function landReliefFraction(rawHeight, terrain) {
  if (rawHeight <= AZGAAR_LAND_HEIGHT) return 0;
  if (usesAzgaarElevationCurve(terrain)) {
    const exponent = resolvePositive(terrain.heightExponent, DEFAULT_AZGAAR_HEIGHT_EXPONENT);
    const peak = azgaarLandHeightMeters(100, exponent, terrain.elevationScale);
    if (!(peak > 0)) return 0;
    return clamp(azgaarLandHeightMeters(rawHeight, exponent, terrain.elevationScale) / peak, 0, 1);
  }
  const normalized = clamp((rawHeight - AZGAAR_LAND_HEIGHT) / (100 - AZGAAR_LAND_HEIGHT), 0, 1);
  const exponent = terrain?.reliefExponent ?? 1;
  return exponent === 1 ? normalized : normalized ** exponent;
}

/** Converts an Azgaar raw elevation (0..100) to world metres. */
export function convertAzgaarHeight(rawHeight, terrain) {
  if (rawHeight < AZGAAR_LAND_HEIGHT) {
    return terrain.minHeight * clamp((AZGAAR_LAND_HEIGHT - rawHeight) / AZGAAR_LAND_HEIGHT, 0, 1) * 0.35;
  }
  if (usesAzgaarElevationCurve(terrain)) {
    return azgaarLandHeightMeters(
      rawHeight,
      resolvePositive(terrain.heightExponent, DEFAULT_AZGAAR_HEIGHT_EXPONENT),
      terrain.elevationScale,
    );
  }
  const exaggeration = terrain.verticalExaggeration ?? 1;
  return landReliefFraction(rawHeight, terrain) * terrain.maxHeight * 0.85 * exaggeration;
}

/**
 * Deterministic thermal-talus slope relaxation on the imported macro elevation
 * atlas (land texels only). Caps extreme cliffs created by horizontal compression
 * while preserving coastlines and leaving gentle terrain untouched.
 */
export function relaxMacroElevationSlopes(
  rawElevation,
  width,
  height,
  {
    metersPerAtlasPixel,
    heightExponent = DEFAULT_AZGAAR_HEIGHT_EXPONENT,
    elevationScale = 0.45,
    maxMacroSlope = 0.75,
    passes = 6,
  },
) {
  if (!Number.isFinite(metersPerAtlasPixel) || metersPerAtlasPixel <= 0
      || !Number.isFinite(maxMacroSlope) || maxMacroSlope <= 0
      || !(passes > 0)) {
    return rawElevation;
  }
  const maxStepMeters = maxMacroSlope * metersPerAtlasPixel;
  const length = width * height;
  const meters = new Float64Array(length);
  const isLand = new Uint8Array(length);
  let anyLand = false;

  for (let i = 0; i < length; i += 1) {
    if (rawElevation[i] >= AZGAAR_LAND_HEIGHT) {
      isLand[i] = 1;
      meters[i] = azgaarLandHeightMeters(rawElevation[i], heightExponent, elevationScale);
      anyLand = true;
    }
  }
  if (!anyLand) return rawElevation;

  const delta = new Float64Array(length);
  const offsets = [-1, 1, -width, width];
  for (let pass = 0; pass < passes; pass += 1) {
    delta.fill(0);
    let moved = false;
    for (let y = 0; y < height; y += 1) {
      const row = y * width;
      for (let x = 0; x < width; x += 1) {
        const index = row + x;
        if (!isLand[index]) continue;
        const own = meters[index];
        let maxExcess = 0;
        let totalExcess = 0;
        let neighborCount = 0;
        for (let k = 0; k < 4; k += 1) {
          if ((k === 0 && x === 0) || (k === 1 && x === width - 1)
              || (k === 2 && y === 0) || (k === 3 && y === height - 1)) {
            continue;
          }
          const neighbor = index + offsets[k];
          const neighborHeight = isLand[neighbor] ? meters[neighbor] : 0;
          const excess = (own - neighborHeight) - maxStepMeters;
          if (excess > 0) {
            if (excess > maxExcess) maxExcess = excess;
            totalExcess += excess;
            neighborCount += 1;
          }
        }
        if (neighborCount === 0) continue;
        moved = true;
        // Transfer half of the largest excess so relaxation converges smoothly
        // without oscillating across neighbouring texels.
        const transfer = maxExcess * 0.5;
        delta[index] -= transfer;
        for (let k = 0; k < 4; k += 1) {
          if ((k === 0 && x === 0) || (k === 1 && x === width - 1)
              || (k === 2 && y === 0) || (k === 3 && y === height - 1)) {
            continue;
          }
          const neighbor = index + offsets[k];
          if (!isLand[neighbor]) continue;
          const excess = (own - meters[neighbor]) - maxStepMeters;
          if (excess > 0) {
            delta[neighbor] += transfer * (excess / totalExcess);
          }
        }
      }
    }
    if (!moved) break;
    for (let i = 0; i < length; i += 1) {
      if (isLand[i]) meters[i] = Math.max(0, meters[i] + delta[i]);
    }
  }

  for (let i = 0; i < length; i += 1) {
    if (isLand[i]) {
      rawElevation[i] = metersToAzgaarRawHeight(meters[i], heightExponent, elevationScale);
    }
  }
  return rawElevation;
}
