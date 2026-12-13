import { bakeRegionalMorphology } from './RegionalMorphologyBaker.js';

/**
 * 16 x 16 km experimental alpine mountain region preset (M0).
 *
 * Includes interconnected peak massifs, a winding main river valley,
 * branching tributaries carved by stream-power erosion, foothills, and a
 * walkable mountain pass — plus fixed evaluation camera poses for
 * before-and-after silhouette comparisons.
 */

export const ALPINE_LAB_REGION_METERS = 16384;
export const ALPINE_LAB_SPACING_METERS = 32;

export const ALPINE_LAB_VIEWPOINTS = Object.freeze([
  Object.freeze({
    id: 'valley-floor',
    label: 'Main valley looking up at the primary alpine massif',
    positionMeters: [4200, 12800],
    yawDegrees: 38,
    pitchDegrees: 14,
  }),
  Object.freeze({
    id: 'ridge-panorama',
    label: 'High western ridge overlooking the interconnected range and valley',
    positionMeters: [3800, 5200],
    yawDegrees: 112,
    pitchDegrees: -8,
  }),
  Object.freeze({
    id: 'pass-approach',
    label: 'Approach to the eastern mountain pass saddle',
    positionMeters: [10600, 10200],
    yawDegrees: 18,
    pitchDegrees: 8,
  }),
  Object.freeze({
    id: 'summit-crest',
    label: 'North-central peak crest looking across tributaries and foothills',
    positionMeters: [8400, 4400],
    yawDegrees: 195,
    pitchDegrees: -12,
  }),
]);

function smoothstep(edge0, edge1, value) {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Bakes the deterministic 16 x 16 km experimental region for any mountain
 * profile (defaults to `alpine`) with optional parameter overrides for the
 * Mountain Lab.
 */
export function bakeMountainLabRegion({
  profileCatalog,
  profileName = 'alpine',
  overrides = {},
  seed = 918273,
  sizeMeters = ALPINE_LAB_REGION_METERS,
  spacingMeters = ALPINE_LAB_SPACING_METERS,
  reuseDrainageWorkspace = false,
} = {}) {
  const baseProfile = profileCatalog?.profiles?.[profileName] ?? profileCatalog?.[profileName];
  if (!baseProfile) {
    throw new Error(`Unknown mountain profile "${profileName}".`);
  }
  const profile = { ...baseProfile, ...overrides };
  const scale = sizeMeters / ALPINE_LAB_REGION_METERS;
  const pt = (x, z) => [x * scale, z * scale];

  // Smooth regional uplift dome so foothills descend naturally toward the edges.
  const sampleUpliftMask = (worldX, worldZ) => {
    const nx = (worldX / sizeMeters) * 2 - 1;
    const nz = (worldZ / sizeMeters) * 2 - 1;
    const radial = Math.hypot(nx, nz);
    return 1 - smoothstep(0.42, 0.98, radial);
  };

  // Gentle regional slope from north-west highlands down toward the south-east lowland.
  const sampleBaseElevation = (worldX, worldZ) => {
    const u = worldX / sizeMeters;
    const v = worldZ / sizeMeters;
    return 110 + (1 - v) * 240 + (1 - u) * 140;
  };

  // Interconnected mountain ridgelines framing the main valley.
  const ridgeSpines = [
    {
      points: [pt(2400, 5600), pt(5400, 3800), pt(8800, 4200), pt(12400, 5200)],
      radiusMeters: 3400 * scale,
      boostMeters: profile.upliftMeters * 0.26,
    },
    {
      points: [pt(5400, 3800), pt(4800, 7400), pt(3400, 10800)],
      radiusMeters: 2600 * scale,
      boostMeters: profile.upliftMeters * 0.18,
    },
    {
      points: [pt(8800, 4200), pt(10600, 7600), pt(12800, 10600)],
      radiusMeters: 2600 * scale,
      boostMeters: profile.upliftMeters * 0.20,
    },
  ];

  // Winding main river valley through the heart of the massif.
  const rivers = [
    {
      points: [
        pt(7800, 6200),
        pt(7200, 8400),
        pt(6200, 10800),
        pt(5400, 13400),
        pt(4800, 16384),
      ],
      widthMeters: 140 * scale,
      bedElevation: 120,
    },
  ];

  // Walkable mountain pass crossing the eastern ridge spur.
  const passes = [
    {
      points: [pt(8400, 9200), pt(10800, 8400), pt(13600, 7600)],
      halfWidthMeters: 900 * scale,
      saddleElevation: 480 + profile.upliftMeters * 0.22,
    },
  ];

  return bakeRegionalMorphology({
    reuseDrainageWorkspace,
    originX: 0,
    originZ: 0,
    sizeMeters,
    spacingMeters,
    profile,
    seed,
    sampleBaseElevation,
    sampleUpliftMask,
    rivers,
    passes,
    ridgeSpines,
    fluvialIterations: overrides.fluvialIterations ?? 8,
    thermalIterations: overrides.thermalIterations ?? 10,
  });
}

/** Summarizes elevation, relief, slope, curvature, drainage, and talus for QA. */
export function summarizeMountainMorphology(region) {
  const pct = (arr, q) => arr[Math.min(arr.length - 1, Math.floor(q * arr.length))];
  const sortedH = Float32Array.from(region.elevation).sort();
  const sortedS = Float32Array.from(region.slope).sort();
  const sortedD = Float32Array.from(region.drainage).sort();
  const sortedT = Float32Array.from(region.talus).sort();

  const minH = sortedH[0];
  const maxH = sortedH[sortedH.length - 1];
  const r = (v, d = 1) => Number(v.toFixed(d));
  const fieldBytes = region.elevation.byteLength;

  return {
    profile: region.profileName,
    grid: [region.width, region.height],
    sizeMeters: region.sizeMeters,
    spacingMeters: region.spacingMeters,
    elevationFieldKiB: r(fieldBytes / 1024, 1),
    elevationM: {
      min: r(minH, 0),
      p50: r(pct(sortedH, 0.5), 0),
      p90: r(pct(sortedH, 0.9), 0),
      p99: r(pct(sortedH, 0.99), 0),
      max: r(maxH, 0),
      totalRelief: r(maxH - minH, 0),
    },
    slope: {
      p50: r(pct(sortedS, 0.5), 3),
      p90: r(pct(sortedS, 0.9), 3),
      p99: r(pct(sortedS, 0.99), 3),
      max: r(sortedS[sortedS.length - 1], 3),
    },
    drainageP95: r(pct(sortedD, 0.95), 3),
    talusP95: r(pct(sortedT, 0.95), 3),
  };
}
