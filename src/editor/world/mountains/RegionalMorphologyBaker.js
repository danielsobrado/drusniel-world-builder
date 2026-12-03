import { valueNoise } from '../valueNoise2d.js';
import {
  applyStreamPowerErosion,
  applyThermalErosion,
  computeSlopeAndCurvature,
} from './DrainageNetwork.js';

/**
 * Offline / worker regional mountain morphology baker (M3, M4, M5, M7).
 *
 * Generates a compact regional height & morphology cache (default 16 x 16 km at
 * 32 m spacing = 512 x 512 samples ≈ 1 MB per Float32 field):
 *   1. Multi-scale connected mountain range structure (massifs, primary ridges,
 *      secondary spurs, ravines, plus profile-specific volcanic/terrace shaping).
 *   2. Preserves prescribed major river valleys as hydrological sinks.
 *   3. Carves connected valleys & tributaries via stream-power erosion.
 *   4. Relaxes unstable cliffs & deposits foothill talus via thermal erosion.
 *   5. Outputs elevation, slope, curvature, normalized drainage, and talus maps.
 */

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function smoothstep(edge0, edge1, value) {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function pointSegmentDistance(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-9) return Math.hypot(px - ax, pz - az);
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function polylineDistance(px, pz, points) {
  let best = Infinity;
  for (let i = 1; i < points.length; i += 1) {
    const d = pointSegmentDistance(
      px,
      pz,
      points[i - 1][0],
      points[i - 1][1],
      points[i][0],
      points[i][1],
    );
    if (d < best) best = d;
  }
  return best;
}

/** Domain-warped ridged multifractal aligned to physical world metres. */
function ridgedOctave(worldX, worldZ, wavelengthMeters, sharpness, seed) {
  const warpScale = wavelengthMeters * 0.55;
  const warpReach = wavelengthMeters * 0.22;
  const wx = worldX + valueNoise(worldX / warpScale, worldZ / warpScale, seed + 101) * warpReach;
  const wz = worldZ + valueNoise(worldX / warpScale, worldZ / warpScale, seed + 211) * warpReach;
  const folded = 1 - Math.abs(valueNoise(wx / wavelengthMeters, wz / wavelengthMeters, seed));
  return clamp(folded, 0, 1) ** sharpness;
}

/**
 * Bakes a deterministic regional mountain morphology tile.
 *
 * @param {object} options
 * @param {number} [options.originX=0] world X of sample (0, 0), metres
 * @param {number} [options.originZ=0] world Z of sample (0, 0), metres
 * @param {number} [options.sizeMeters=16384] tile side length, metres
 * @param {number} [options.spacingMeters=32] grid spacing, metres
 * @param {object} options.profile resolved or blended mountain profile
 * @param {number} [options.seed=918273] deterministic generator seed
 * @param {(worldX: number, worldZ: number) => number} [options.sampleBaseElevation] optional macro base elevation
 * @param {(worldX: number, worldZ: number) => number} [options.sampleUpliftMask] optional 0..1 mountain region mask
 * @param {Array<{ points: Array<[number, number]>, widthMeters?: number, bedElevation?: number }>} [options.rivers]
 * @param {Array<{ points: Array<[number, number]>, halfWidthMeters?: number, saddleElevation?: number }>} [options.passes]
 * @param {Array<{ points: Array<[number, number]>, radiusMeters?: number, boostMeters?: number }>} [options.ridgeSpines]
 * @param {number} [options.fluvialIterations=8]
 * @param {number} [options.thermalIterations=10]
 */
export function bakeRegionalMorphology({
  originX = 0,
  originZ = 0,
  sizeMeters = 16384,
  spacingMeters = 32,
  profile,
  seed = 918273,
  sampleBaseElevation = null,
  sampleUpliftMask = null,
  rivers = [],
  passes = [],
  ridgeSpines = [],
  fluvialIterations = 8,
  thermalIterations = 10,
}) {
  if (!profile) throw new Error('bakeRegionalMorphology requires a resolved mountain profile.');
  const gridSize = Math.max(16, Math.round(sizeMeters / spacingMeters) + 1);
  const width = gridSize;
  const height = gridSize;
  const length = width * height;

  const elevation = new Float32Array(length);
  const upliftMask = new Float32Array(length);
  const riverMask = new Uint8Array(length);

  const sharpness = profile.ridgeSharpness;
  const uplift = profile.upliftMeters;
  const massifW = profile.massifWavelengthMeters;
  const primaryW = profile.primaryRidgeWavelengthMeters;
  const secondaryW = profile.secondaryRidgeWavelengthMeters;
  const ravineW = profile.ravineWavelengthMeters;
  const foothill = profile.foothillStrength;
  const craterStrength = profile.craterStrength ?? 0;

  const centerX = originX + sizeMeters * 0.5;
  const centerZ = originZ + sizeMeters * 0.5;

  // Stage 1 & 2: Base elevation + connected multi-scale mountain range uplift.
  for (let z = 0; z < height; z += 1) {
    const worldZ = originZ + z * spacingMeters;
    const row = z * width;
    for (let x = 0; x < width; x += 1) {
      const worldX = originX + x * spacingMeters;
      const idx = row + x;

      const base = sampleBaseElevation ? sampleBaseElevation(worldX, worldZ) : 0;
      const mask = sampleUpliftMask ? clamp(sampleUpliftMask(worldX, worldZ), 0, 1) : 1;
      upliftMask[idx] = mask;

      // Multi-scale hierarchy: massif (3-12 km) -> primary ridge (1-8 km) ->
      // secondary spurs (200-1000 m) -> ravines (30-300 m).
      const massif = ridgedOctave(worldX, worldZ, massifW, Math.max(0.8, sharpness * 0.8), seed + 1301);
      const primary = ridgedOctave(worldX, worldZ, primaryW, sharpness, seed + 2417);
      const secondary = ridgedOctave(worldX, worldZ, secondaryW, sharpness * 0.9, seed + 3529);
      const ravine = ridgedOctave(worldX, worldZ, ravineW, 1.1, seed + 4637);

      // Connected ridgelines: primary ridges ride along massifs, secondary spurs branch off primaries.
      const connectedRange = massif * 0.52
        + primary * (0.28 + 0.22 * massif)
        + secondary * (0.10 + 0.12 * primary)
        + ravine * 0.04;

      // Foothill apron softens the outer edge of the mountain mask.
      const apron = foothill * smoothstep(0.05, 0.55, mask) * (1 - 0.5 * mask)
        * (0.5 + 0.5 * valueNoise(worldX / (secondaryW * 1.4), worldZ / (secondaryW * 1.4), seed + 5741));

      let h = base + (connectedRange * uplift * mask) + (apron * uplift * 0.22);

      // Optional volcanic cone & summit caldera shaping.
      if (craterStrength > 0.01) {
        const dist = Math.hypot(worldX - centerX, worldZ - centerZ);
        const coneRadius = massifW * 0.72;
        const cone = Math.max(0, 1 - dist / coneRadius) ** 1.35;
        const craterRadius = coneRadius * 0.14;
        const caldera = dist < craterRadius
          ? (1 - (dist / craterRadius) ** 2) * 0.26 * craterStrength
          : 0;
        h += (cone - caldera) * uplift * 0.45 * craterStrength * mask;
      }

      // Optional explicit tectonic ridge spines (e.g. interconnected alpine crests in Mountain Lab).
      for (const spine of ridgeSpines) {
        const d = polylineDistance(worldX, worldZ, spine.points);
        const radius = spine.radiusMeters ?? 2800;
        if (d < radius) {
          const w = 1 - smoothstep(0, radius, d);
          const crestShape = (w ** 1.45) * (0.72 + 0.28 * primary);
          h += crestShape * (spine.boostMeters ?? uplift * 0.55);
        }
      }

      // Optional mountain pass saddle corridors.
      for (const pass of passes) {
        const d = polylineDistance(worldX, worldZ, pass.points);
        const halfW = pass.halfWidthMeters ?? 750;
        if (d < halfW) {
          const w = 1 - smoothstep(0, halfW, d);
          const target = pass.saddleElevation ?? (base + uplift * 0.32);
          if (h > target) {
            h = h * (1 - w * 0.78) + target * (w * 0.78);
          }
        }
      }

      // Stage 3: Preserve prescribed major river channels as valley troughs & drainage sinks.
      for (const river of rivers) {
        const d = polylineDistance(worldX, worldZ, river.points);
        const valleyRadius = (river.widthMeters ?? 120) * 5.5;
        if (d < valleyRadius) {
          const channelRadius = Math.max(spacingMeters * 1.1, (river.widthMeters ?? 120) * 0.65);
          const bed = river.bedElevation ?? Math.max(2, base * 0.35);
          const w = 1 - smoothstep(channelRadius * 0.5, valleyRadius, d);
          h = h * (1 - w * 0.88) + bed * (w * 0.88);
          if (d <= channelRadius) {
            riverMask[idx] = 2;
            h = Math.min(h, bed);
          } else if (riverMask[idx] === 0) {
            riverMask[idx] = 1;
          }
        }
      }

      elevation[idx] = h;
    }
  }

  // Stage 4: Stream-power fluvial erosion (carves connected valleys & tributaries).
  const drainageResult = applyStreamPowerErosion(elevation, width, height, spacingMeters, profile, {
    iterations: fluvialIterations,
    riverMask,
    upliftMask,
  });

  // Stage 5: Thermal erosion (relaxes steep cliffs & accumulates scree/talus aprons).
  const talusRaw = new Float32Array(length);
  applyThermalErosion(elevation, talusRaw, width, height, spacingMeters, {
    talusSlope: profile.thermalTalusSlope,
    strength: profile.thermalStrength,
    iterations: thermalIterations,
    riverMask,
  });

  // Stage 6: Derive normalized slope, curvature, drainage accumulation, and talus maps.
  const { slope, curvature } = computeSlopeAndCurvature(elevation, width, height, spacingMeters);
  const drainage = new Float32Array(length);
  const talus = new Float32Array(length);
  const maxLogArea = Math.log1p(width * height * 0.08);
  for (let i = 0; i < length; i += 1) {
    drainage[i] = clamp(Math.log1p(drainageResult.area[i]) / maxLogArea, 0, 1);
    talus[i] = clamp(talusRaw[i] / 12, 0, 1);
  }

  return {
    width,
    height,
    originX,
    originZ,
    sizeMeters: (width - 1) * spacingMeters,
    spacingMeters,
    profileName: profile.name ?? 'custom',
    seed,
    elevation,
    slope,
    curvature,
    drainage,
    talus,
  };
}
