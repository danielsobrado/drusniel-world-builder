/**
 * Deterministic settlement benchmark scenes, lighting/weather presets, and
 * diagnostic views for the Phase 0 Golden Street Visual Quality Laboratory.
 *
 * Pure module (zero Three.js imports) so all 8 settlement poses can be verified
 * deterministically in unit tests and resolved identically in the browser.
 */

export const SETTLEMENT_LAB_CONDITIONS = Object.freeze({
  morning: Object.freeze({ id: 'morning', hour: 7, weather: 'off', weatherIntensity: 0 }),
  midday: Object.freeze({ id: 'midday', hour: 12, weather: 'off', weatherIntensity: 0 }),
  sunset: Object.freeze({ id: 'sunset', hour: 18.6, weather: 'off', weatherIntensity: 0 }),
  night: Object.freeze({ id: 'night', hour: 21, weather: 'off', weatherIntensity: 0 }),
  overcast: Object.freeze({ id: 'overcast', hour: 12, weather: 'overcast', weatherIntensity: 1 }),
  rainy: Object.freeze({ id: 'rainy', hour: 12, weather: 'rain', weatherIntensity: 1 }),
});

export const SETTLEMENT_LAB_DIAGNOSTIC_MODES = Object.freeze([
  'D00', // Final rendered frame
  'D01', // Resolved unlit albedo
  'D05', // Surface normals
  'D06', // Roughness
  'D28', // Material ambient occlusion (aoMap)
  'D08', // Ground-contact AO (WSC)
  'D16', // Direct lighting
  'D17', // Indirect lighting
  'D18', // Emissive contribution
  'D19', // Shadow contribution
  'D29', // Shadow cascade coverage
  'D30', // Texture mipmap density
  'D20', // LOD classification
]);

export const SETTLEMENT_LAB_SCENE_IDS = Object.freeze([
  'main-street',
  'narrow-alley',
  'market-square',
  'settlement-entrance',
  'hillside-settlement',
  'facade-closeup',
  'rooftop-view',
  'settlement-approach',
]);

export const GOLDEN_STREET_SHORTCUT_SCENES = Object.freeze([
  'main-street',
  'facade-closeup',
  'hillside-settlement',
  'settlement-approach',
]);

/** Canonical camera yaw (radians) facing from (fromX, fromZ) toward (toX, toZ). */
export function yawBetween(fromX, fromZ, toX, toZ) {
  return Math.atan2(-(toX - fromX), -(toZ - fromZ));
}

function planToCanonical(originX, originZ, px, pz) {
  return { x: originX + px, z: originZ - pz };
}

function furthestPoint(points) {
  return [...points].sort((a, b) => Math.hypot(b[0], b[1]) - Math.hypot(a[0], a[1]))[0];
}

function streetLength(street) {
  let total = 0;
  for (let i = 1; i < (street?.points?.length ?? 0); i += 1) {
    total += Math.hypot(
      street.points[i][0] - street.points[i - 1][0],
      street.points[i][1] - street.points[i - 1][1],
    );
  }
  return total;
}

function interpolatePolyline(points, fraction) {
  if (!points?.length) return [0, 0];
  if (points.length === 1) return [...points[0]];
  const segments = [];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const len = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    segments.push({ a: points[i - 1], b: points[i], len });
    total += len;
  }
  if (total <= 1e-6) return [...points[0]];
  let target = Math.max(0, Math.min(1, fraction)) * total;
  for (const seg of segments) {
    if (target <= seg.len || seg === segments.at(-1)) {
      const t = seg.len > 1e-6 ? Math.max(0, Math.min(1, target / seg.len)) : 0;
      return [seg.a[0] + (seg.b[0] - seg.a[0]) * t, seg.a[1] + (seg.b[1] - seg.a[1]) * t];
    }
    target -= seg.len;
  }
  return [...points.at(-1)];
}

function pickPrimaryMainStreet(plan) {
  const streets = plan.streets ?? [];
  return (
    streets.find((item) => item.kind === 'main' && !item.avenue && item.points?.length >= 2)
    ?? streets.find((item) => item.kind === 'main' && item.points?.length >= 2)
    ?? streets.find((item) => item.points?.length >= 2)
    ?? null
  );
}

function pickAlleyStreet(plan, mainStreet) {
  const streets = (plan.streets ?? []).filter((item) => item !== mainStreet && item.points?.length >= 2);
  const lanes = streets.filter((item) => item.kind === 'lane' && streetLength(item) >= 12);
  if (lanes.length) return lanes[0];
  const secondary = streets.filter((item) => item.kind !== 'walk' && streetLength(item) >= 12);
  if (secondary.length) return secondary[0];
  return mainStreet;
}

function buildingFrontNormal(building) {
  // In plan space, `front` is `[x, z]` (SettlementPlots) or `{ x, z }`; compute outward street normal.
  const fx = Array.isArray(building.front) ? building.front[0] : building.front?.x;
  const fz = Array.isArray(building.front) ? building.front[1] : building.front?.z;
  if (Number.isFinite(fx) && Number.isFinite(fz)) {
    const dx = fx - building.x;
    const dz = fz - building.z;
    const len = Math.hypot(dx, dz);
    if (len > 1e-3) return [dx / len, dz / len];
  }
  const yaw = Number.isFinite(building.yaw) ? building.yaw : 0;
  return [Math.sin(yaw), Math.cos(yaw)];
}

function pickHillsideBuilding(plan, sampleHeight) {
  const candidates = (plan.buildings ?? []).filter((b) => b.front && b.kind !== 'wall' && b.kind !== 'tower' && b.kind !== 'gatehouse');
  if (!candidates.length) return null;
  let best = candidates[0];
  let bestSlope = -1;
  for (const b of candidates) {
    const hw = Math.max(3, (b.width ?? 8) * 0.5 + 3);
    const hd = Math.max(3, (b.depth ?? 8) * 0.5 + 3);
    const heights = [
      sampleHeight(b.x - hw, b.z),
      sampleHeight(b.x + hw, b.z),
      sampleHeight(b.x, b.z - hd),
      sampleHeight(b.x, b.z + hd),
    ];
    const spread = Math.max(...heights) - Math.min(...heights);
    if (spread > bestSlope) {
      bestSlope = spread;
      best = b;
    }
  }
  return { building: best, slopeSpread: bestSlope };
}

function pickFacadeBuilding(plan, referencePlanPoint) {
  const candidates = (plan.buildings ?? []).filter((b) => b.front && b.door && b.kind !== 'gatehouse');
  const pool = candidates.length ? candidates : (plan.buildings ?? []).filter((b) => b.front);
  if (!pool.length) return null;
  return [...pool].sort((a, b) => (
    Math.hypot(a.x - referencePlanPoint[0], a.z - referencePlanPoint[1])
    - Math.hypot(b.x - referencePlanPoint[0], b.z - referencePlanPoint[1])
  ))[0];
}

/**
 * Resolves all 8 deterministic settlement visual lab camera poses from a
 * settlement's canonical plan.
 *
 * @param {object} params
 * @param {{ id: number, name?: string, cellX: number, cellZ: number }} params.settlement
 * @param {object} params.plan output of `planSettlement`
 * @param {number} params.tileSize world tile size in metres
 * @param {(px: number, pz: number) => number} [params.sampleHeight] plan-space height sampler
 * @returns {Record<string, object>}
 */
export function resolveSettlementLabPoses({ settlement, plan, tileSize, sampleHeight = () => 12 }) {
  const originX = settlement.cellX * tileSize;
  const originZ = -settlement.cellZ * tileSize;
  const mainStreet = pickPrimaryMainStreet(plan);
  if (!mainStreet) throw new Error(`Settlement ${settlement.id} has no streets for visual lab.`);

  const endpoint = furthestPoint(mainStreet.points);
  const endLen = Math.hypot(endpoint[0], endpoint[1]) || 1;
  const unitX = endpoint[0] / endLen;
  const unitZ = endpoint[1] / endLen;
  const baseMeta = {
    world: 'astalor',
    burgId: Number(settlement.id),
    burgName: settlement.name ?? plan.name ?? `burg-${settlement.id}`,
  };

  // 1. Main medieval street (Golden Street)
  const mainPlan = [endpoint[0] * 0.35, endpoint[1] * 0.35];
  const mainPos = planToCanonical(originX, originZ, mainPlan[0], mainPlan[1]);
  const mainCenter = planToCanonical(originX, originZ, 0, 0);
  const mainStreetPose = {
    ...baseMeta,
    id: 'main-street',
    label: 'Main medieval street (Golden Street)',
    x: mainPos.x,
    z: mainPos.z,
    yaw: yawBetween(mainPos.x, mainPos.z, mainCenter.x, mainCenter.z),
    pitch: 0.04,
    mode: 'player',
    heightAboveGround: 1.7,
    fov: 68,
  };

  // 2. Narrow residential alley
  const alleyStreet = pickAlleyStreet(plan, mainStreet);
  const alleyFromPlan = interpolatePolyline(alleyStreet.points, 0.25);
  const alleyToPlan = interpolatePolyline(alleyStreet.points, 0.78);
  const alleyFrom = planToCanonical(originX, originZ, alleyFromPlan[0], alleyFromPlan[1]);
  const alleyTo = planToCanonical(originX, originZ, alleyToPlan[0], alleyToPlan[1]);
  const narrowAlleyPose = {
    ...baseMeta,
    id: 'narrow-alley',
    label: 'Narrow residential alley',
    x: alleyFrom.x,
    z: alleyFrom.z,
    yaw: yawBetween(alleyFrom.x, alleyFrom.z, alleyTo.x, alleyTo.z),
    pitch: -0.02,
    mode: 'player',
    heightAboveGround: 1.7,
    fov: 68,
  };

  // 3. Market square
  const primarySquare = plan.squares?.[0] ?? { x: 0, z: 0, radius: plan.squareRadius ?? 16 };
  const sqRadius = Math.max(8, (primarySquare.radius ?? 16) * 0.82);
  const sqStand = planToCanonical(
    originX,
    originZ,
    primarySquare.x + unitX * sqRadius,
    primarySquare.z + unitZ * sqRadius,
  );
  const sqCenter = planToCanonical(originX, originZ, primarySquare.x, primarySquare.z);
  const marketSquarePose = {
    ...baseMeta,
    id: 'market-square',
    label: 'Market square',
    x: sqStand.x,
    z: sqStand.z,
    yaw: yawBetween(sqStand.x, sqStand.z, sqCenter.x, sqCenter.z),
    pitch: 0.02,
    mode: 'player',
    heightAboveGround: 1.7,
    fov: 68,
  };

  // 4. Settlement entrance (outside gatehouse looking in)
  let entranceStandPlan = [endpoint[0] + unitX * 18, endpoint[1] + unitZ * 18];
  let entranceLookPlan = [endpoint[0] - unitX * 12, endpoint[1] - unitZ * 12];
  const firstApproach = plan.approaches?.find((item) => item.points?.length >= 2);
  if (firstApproach) {
    entranceStandPlan = interpolatePolyline(firstApproach.points, 0.35);
    entranceLookPlan = firstApproach.points[0];
  } else {
    const gate = (plan.buildings ?? []).find((b) => b.kind === 'gatehouse' && !b.front);
    if (gate) {
      const glen = Math.hypot(gate.x, gate.z) || 1;
      entranceStandPlan = [gate.x + (gate.x / glen) * 18, gate.z + (gate.z / glen) * 18];
      entranceLookPlan = [gate.x, gate.z];
    }
  }
  const entranceStand = planToCanonical(originX, originZ, entranceStandPlan[0], entranceStandPlan[1]);
  const entranceLook = planToCanonical(originX, originZ, entranceLookPlan[0], entranceLookPlan[1]);
  const settlementEntrancePose = {
    ...baseMeta,
    id: 'settlement-entrance',
    label: 'Settlement entrance',
    x: entranceStand.x,
    z: entranceStand.z,
    yaw: yawBetween(entranceStand.x, entranceStand.z, entranceLook.x, entranceLook.z),
    pitch: 0.04,
    mode: 'player',
    heightAboveGround: 1.7,
    fov: 68,
  };

  // 5. Hillside settlement (steepest slope building/embankment)
  const hillPick = pickHillsideBuilding(plan, sampleHeight);
  let hillStand = mainPos;
  let hillLook = mainCenter;
  if (hillPick?.building) {
    const b = hillPick.building;
    const [nx, nz] = buildingFrontNormal(b);
    const standoff = Math.max(10, (b.depth ?? 8) * 0.5 + 8);
    // Offset slightly along the facade tangent for a 3/4 view of the slope/foundation.
    hillStand = planToCanonical(originX, originZ, b.x + nx * standoff - nz * 4.5, b.z + nz * standoff + nx * 4.5);
    hillLook = planToCanonical(originX, originZ, b.x, b.z);
  }
  const hillsidePose = {
    ...baseMeta,
    id: 'hillside-settlement',
    label: 'Hillside settlement embankment',
    x: hillStand.x,
    z: hillStand.z,
    yaw: yawBetween(hillStand.x, hillStand.z, hillLook.x, hillLook.z),
    pitch: 0.02,
    mode: 'player',
    heightAboveGround: 1.7,
    fov: 68,
    slopeSpreadMeters: hillPick?.slopeSpread ?? null,
  };

  // 6. Building facade close-up
  const facadeBuilding = pickFacadeBuilding(plan, mainPlan);
  let facadeStand = mainPos;
  let facadeLook = mainCenter;
  if (facadeBuilding) {
    const [nx, nz] = buildingFrontNormal(facadeBuilding);
    const standoff = Math.max(4.5, (facadeBuilding.depth ?? 8) * 0.5 + 3.6);
    facadeStand = planToCanonical(
      originX,
      originZ,
      facadeBuilding.x + nx * standoff,
      facadeBuilding.z + nz * standoff,
    );
    facadeLook = planToCanonical(originX, originZ, facadeBuilding.x, facadeBuilding.z);
  }
  const facadeCloseupPose = {
    ...baseMeta,
    id: 'facade-closeup',
    label: 'Building facade close-up',
    x: facadeStand.x,
    z: facadeStand.z,
    yaw: yawBetween(facadeStand.x, facadeStand.z, facadeLook.x, facadeLook.z),
    pitch: 0.06,
    mode: 'player',
    heightAboveGround: 1.7,
    fov: 58,
    buildingKind: facadeBuilding?.kind ?? null,
  };

  // 7. Rooftop view
  const roofStand = planToCanonical(originX, originZ, unitX * 28, unitZ * 28);
  const rooftopPose = {
    ...baseMeta,
    id: 'rooftop-view',
    label: 'Rooftop overview',
    x: roofStand.x,
    z: roofStand.z,
    yaw: yawBetween(roofStand.x, roofStand.z, mainCenter.x, mainCenter.z),
    pitch: -0.45,
    mode: 'fly',
    heightAboveGround: 22,
    fov: 60,
  };

  // 8. Settlement approach from outside
  const approachDist = endLen + 85;
  const approachStand = planToCanonical(originX, originZ, unitX * approachDist, unitZ * approachDist);
  const approachPose = {
    ...baseMeta,
    id: 'settlement-approach',
    label: 'Settlement approach from outside',
    x: approachStand.x,
    z: approachStand.z,
    yaw: yawBetween(approachStand.x, approachStand.z, mainCenter.x, mainCenter.z),
    pitch: 0.02,
    mode: 'player',
    heightAboveGround: 1.7,
    fov: 62,
  };

  return {
    'main-street': mainStreetPose,
    'narrow-alley': narrowAlleyPose,
    'market-square': marketSquarePose,
    'settlement-entrance': settlementEntrancePose,
    'hillside-settlement': hillsidePose,
    'facade-closeup': facadeCloseupPose,
    'rooftop-view': rooftopPose,
    'settlement-approach': approachPose,
  };
}
