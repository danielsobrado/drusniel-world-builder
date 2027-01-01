import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import {
  DEFAULT_SETTLEMENT_VISUAL_QUALITY,
  getSettlementVisualQualityConfig,
  getSettlementVisualQualityHash,
  registerSettlementVisualQualityConfig,
  resolveSettlementVisualQualityConfig,
} from '../src/config/SettlementVisualQualityConfig.js';
import {
  SettlementGroundBounce,
  townShadowIntensity,
} from '../src/editor/world/settlements/view/SettlementGroundBounce.js';
import {
  FOUNDATION_SPEC,
  createSettlementTerrainHeightSampler,
  planBuildingFoundations,
  planBuildingFoundationsJob,
  settlementFoundationJob,
} from '../src/editor/world/settlements/view/SettlementFoundationGeometry.js';
import { prepareSurfaceJob } from '../src/editor/world/settlements/view/SettlementPreparationJobs.js';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { planSettlement, SETTLEMENT_PLAN_VERSION } from '../src/editor/world/settlements/SettlementPlanner.js';
import { accessCorridorRect, doorAccessRect, doorPlanPosition, planDecor, settlementEntranceRoutes } from '../src/editor/world/settlements/SettlementDecor.js';
import { buildingEntry, buildingRecipe, generatedHouseArchitecture, architecturePoolSuffix } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { rect, rectsOverlap } from '../src/editor/world/settlements/SettlementGeometry.js';
import { SettlementOccupancy } from '../src/editor/world/settlements/SettlementOccupancy.js';
import { planTrim, SETTLEMENT_TRIM } from '../src/editor/world/settlements/SettlementTrim.js';
import { createSettlementTrimParts } from '../src/editor/world/settlements/view/SettlementTrimMesh.js';
import {
  findStreetJunctions,
  settlementPavingJob,
} from '../src/editor/world/settlements/paving/SettlementPavingGeometry.js';
import {
  evaluateSettlementLabGates,
  validateStrictComparison,
} from '../src/editor/performance/qa/SettlementLabGates.js';
import {
  DEFAULT_ARCHITECTURE_GRAMMAR,
  resolveArchitectureGrammarConfig,
  resolveBuildingGrammar,
} from '../src/editor/world/settlements/SettlementArchitectureGrammar.js';
import {
  contourRefineLanes,
  planPedestrianAlleys,
} from '../src/editor/world/settlements/SettlementMorphology.js';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { normalizeProceduralRecipe } from '../src/editor/workshop/ProceduralAssetStore.js';
import { SETTLEMENT_LAB_CONDITIONS, SETTLEMENT_LAB_DIAGNOSTIC_MODES, SETTLEMENT_LAB_SCENE_IDS } from '../src/editor/performance/qa/SettlementVisualLabPoses.js';
import { GpuVisualSampleWindow } from '../src/editor/performance/qa/GpuVisualSampleWindow.js';
import { evaluateHouseLod, needsHouseLod } from '../src/editor/world/settlements/view/SettlementHouseLod.js';
import { entranceAdjustedPad } from '../src/editor/world/settlements/SettlementEntranceGrade.js';
import { createRoofSurface } from '../src/editor/workshop/village/HouseRoofSurface.js';
import { createArchitecturalOcclusionField } from '../src/editor/world/settlements/view/ArchitecturalOcclusionField.js';
import { bakeArchitecturalVertexAo, buildSettlementMeshData } from '../src/editor/world/settlements/view/SettlementMeshData.js';

function assertOutwardBoxWinding(arrays, center, triStart, triCount) {
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const triNormal = new THREE.Vector3();
  const triMid = new THREE.Vector3();
  let foundUpCap = false;
  for (let t = triStart; t < triStart + triCount; t += 1) {
    const ia = arrays.indices[t * 3] * 3;
    const ib = arrays.indices[t * 3 + 1] * 3;
    const ic = arrays.indices[t * 3 + 2] * 3;
    a.set(arrays.positions[ia], arrays.positions[ia + 1], arrays.positions[ia + 2]);
    b.set(arrays.positions[ib], arrays.positions[ib + 1], arrays.positions[ib + 2]);
    c.set(arrays.positions[ic], arrays.positions[ic + 1], arrays.positions[ic + 2]);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    triNormal.crossVectors(ab, ac).normalize();
    triMid.copy(a).add(b).add(c).divideScalar(3).sub(center);
    assert.ok(triNormal.dot(triMid) > 0, `foundation triangle ${t} has inverted inward winding`);
    if (triNormal.y > 0.95) foundUpCap = true;
  }
  assert.ok(foundUpCap, 'foundation box must have an upward-facing (+Y) cap');
}

test('1. YAML integration: modifying YAML changes active runtime config, hash, and live SettlementGroundBounce behavior', () => {
  const rawYaml = readFileSync(new URL('../config/settlement-visual-quality.yaml', import.meta.url), 'utf8');
  const parsed = yaml.load(rawYaml);
  const originalHash = getSettlementVisualQualityHash();
  assert.deepEqual(resolveSettlementVisualQualityConfig(parsed), DEFAULT_SETTLEMENT_VISUAL_QUALITY);

  const modifiedYaml = rawYaml.replace('urbanShadowIntensity: 0.82', 'urbanShadowIntensity: 0.67');
  const modifiedDoc = yaml.load(modifiedYaml);
  try {
    const { config, hash } = registerSettlementVisualQualityConfig(modifiedDoc);
    assert.equal(config.lighting.urbanShadowIntensity, 0.67);
    assert.equal(getSettlementVisualQualityConfig().lighting.urbanShadowIntensity, 0.67);
    assert.equal(townShadowIntensity(), 0.67);
    assert.notEqual(hash, originalHash, 'config hash must change when YAML changes');

    const hemi = new THREE.HemisphereLight('#b4d2e2', '#696b53', 1);
    const dir = new THREE.DirectionalLight('#fff4dc', 2);
    dir.shadow.intensity = 0.45;
    const bounce = new SettlementGroundBounce(() => hemi, () => dir);
    bounce.update({ distance: 10, radius: 100 });
    assert.ok(Math.abs(dir.shadow.intensity - 0.67) < 1e-4, 'runtime SettlementGroundBounce must consume registered YAML');
  } finally {
    registerSettlementVisualQualityConfig(parsed);
  }
  assert.equal(getSettlementVisualQualityHash(), originalHash);
});

test('2-3. Stair riser & landing: steep 2.40 m drop enforces every riser <= 0.18 m with intermediate landing and terrain connection', () => {
  const building = { kind: 'house', x: 0, z: 0, width: 10, depth: 8, yaw: 0, pad: 22.4, front: [0, 6], door: { x: 0, z: 4 } };
  // Downhill ground at z >= 4 sits at 20.0 m (exact 2.40 m drop).
  const heightAt = (_px, pz) => (pz >= 3.5 ? 20.0 : 22.4 - Math.max(0, pz + 4) * 0.3);
  const planned = planBuildingFoundations({ buildings: [building] }, heightAt);
  assert.equal(planned.plinths.length, 1);
  assert.ok(planned.steps.some((s) => s.isLanding), 'steep 2.40 m drop must insert an intermediate landing');

  // Verify EVERY vertical transition from pad down through all steps is strictly <= 0.18 m.
  let prevTop = building.pad;
  for (const step of planned.steps) {
    const riser = prevTop - step.topY;
    assert.ok(riser > 0 && riser <= FOUNDATION_SPEC.stepRise + 1e-6, `riser ${riser.toFixed(4)} m exceeds 0.18 m`);
    assert.ok(step.bottomY < step.minGround, 'step footing must anchor below local terrain');
    prevTop = step.topY;
  }
  // Final tread must connect to ground within one riser.
  const lastStep = planned.steps.at(-1);
  assert.ok(Math.abs(lastStep.topY - lastStep.minGround) <= FOUNDATION_SPEC.stepRise + 1e-6, 'final tread must connect to terrain');
});

test('4-5. Door & furniture clearance: offset doors resolved before decor and entire rotated prop footprints avoid access corridors', () => {
  const streets = [{ kind: 'main', width: 6, points: [[-30, 0], [30, 0]] }];
  const occupancy = new SettlementOccupancy({ streets, squares: [], isBuildable: () => true, sampleHeight: () => 10 });
  const offsetDoorBuilding = {
    kind: 'tavern',
    x: 0,
    z: -9,
    width: 10,
    depth: 8,
    yaw: 0.25,
    front: [0, -3],
    door: { x: 2.4, z: 4, width: 1.2 },
  };
  const access = doorAccessRect(offsetDoorBuilding);
  assert.ok(access);
  const { props } = planDecor({
    profile: { rank: 2, radius: 60, market: false },
    occupancy,
    streets,
    squareRadius: 12,
    squares: [],
    buildings: [offsetDoorBuilding],
    fields: [],
    random: () => 0.2,
    vignetteRandom: () => 0.15,
  });
  for (const prop of props) {
    if (!['bench', 'barrels', 'cart'].includes(prop.kind)) continue;
    const [w, d] = buildingEntry(prop.kind, prop.variant).footprint;
    const propBox = rect(prop.x, prop.z, w, d, prop.yaw);
    assert.equal(rectsOverlap(propBox, access, 0.25), false, `rotated ${prop.kind} footprint overlapped offset door access corridor`);
  }
});

test('5b. Goods stand before the fronts of trades, clear of street and door, and not only in theory', () => {
  const streets = [{ kind: 'main', width: 6, points: [[-30, 0], [30, 0]] }];
  for (const [kind, expected] of [['tavern', ['bench', 'barrels']], ['smithy', ['barrels', 'cart']], ['house', ['bench']]]) {
    const occupancy = new SettlementOccupancy({ streets, squares: [], isBuildable: () => true, sampleHeight: () => 10 });
    const building = { kind, x: -14, z: -11, width: 13, depth: 9, yaw: 0, front: [-14, -3], door: { x: 0, z: 3.6, width: 1.2 } };
    const box = rect(building.x, building.z, building.width, building.depth, building.yaw);
    occupancy.claim(box);
    const { props } = planDecor({
      profile: { rank: 0, radius: 60, market: false }, occupancy, streets, squareRadius: 12, squares: [], buildings: [building], fields: [],
      random: () => 0.9, vignetteRandom: () => 0.15,
    });
    for (const wanted of expected) assert.ok(props.some((prop) => prop.kind === wanted), `${wanted} before a ${kind}`);
  }
});

test('5c. Goods stand along an avenue, and its roadway and a plain road stay free', () => {
  const plan = (avenue) => {
    const streets = [{ kind: 'main', width: 9, avenue, points: [[0, -150], [0, 150]] }];
    return planDecor({
      profile: { rank: 2, radius: 160, market: false }, streets, squareRadius: 12, squares: [], buildings: [], fields: [], random: () => 0.5,
      occupancy: new SettlementOccupancy({ streets, squares: [], isBuildable: () => true, sampleHeight: () => 10 }),
    }).props.filter(({ kind, x }) => ['cart', 'barrels'].includes(kind) && Math.abs(x) < 4.5);
  };
  const goods = plan(true);
  assert.ok(goods.some(({ x }) => x > 0) && goods.some(({ x }) => x < 0));
  const inner = (sign) => Math.min(4.5, ...goods.filter(({ x }) => x * sign > 0).map(({ x }) => Math.abs(x) - 1));
  assert.ok(Math.max(inner(1), inner(-1)) + 4.5 >= 5.5);
  assert.equal(plan(false).length, 0);
});

test('6. Rendering & collision parity + outward normals across rotations and per-vertex footHeight', () => {
  const rotations = [0, Math.PI / 4, Math.PI / 2, Math.PI, -Math.PI / 2, 1.23];
  const settlement = { id: 18, cellX: 10, cellZ: 20 };
  const sampleCell = (cx, cz) => 20 - (cx - 10) * 0.45 - (cz - 20) * 0.35;
  const heightA = createSettlementTerrainHeightSampler(sampleCell, settlement, 2);
  const heightB = createSettlementTerrainHeightSampler(sampleCell, settlement, 2);
  assert.equal(heightA(3.2, -1.7), heightB(3.2, -1.7), 'shared terrain sampler must be identical across rendering & collision');

  for (const yaw of rotations) {
    const building = { kind: 'house', x: 10, z: -8, width: 4.0, depth: 4.0, yaw, pad: 24, front: [10, -2], door: { x: 1.5, z: 2 } };
    const heightAt = (px, pz) => 24 - Math.hypot(px - 10, pz + 8) * 0.45;
    const plan = { buildings: [building] };
    const planned = planBuildingFoundations(plan, heightAt);
    const arrays = drainJob(settlementFoundationJob(plan, heightAt));
    assert.ok(arrays && arrays.footHeights instanceof Float32Array);
    // Uphill vs downhill vertices must have distinct per-vertex footHeights.
    const fhMin = Math.min(...arrays.footHeights);
    const fhMax = Math.max(...arrays.footHeights);
    assert.ok(fhMax - fhMin > 0.2, 'per-vertex footHeight must vary across sloped foundation');
    drainJob(prepareSurfaceJob(arrays, true));
    const p = planned.plinths[0];
    const plinthTop = p.topY - FOUNDATION_SPEC.capHeight;
    const plinthCenter = new THREE.Vector3(p.x, (p.bottomY + plinthTop) * 0.5, -p.z);
    // The plinth is drawn first; with craft masonry its skin precedes its faces, so its
    // triangles run until the first one that rises above its top, where the cap box starts.
    const rises = (t) => [0, 1, 2].some((k) => arrays.positions[arrays.indices[t * 3 + k] * 3 + 1] > plinthTop + 1e-4);
    let plinthTriangles = 0;
    while (plinthTriangles * 3 < arrays.indices.length && !rises(plinthTriangles)) plinthTriangles += 1;
    assertOutwardBoxWinding(arrays, plinthCenter, 0, plinthTriangles);
  }
});

test('6b. Town ground follows the two triangles a terrain cell is drawn as, not a blend across them', () => {
  const corner = (x, z) => (x === 1 && z === 0 ? 1 : 0);
  const heightAt = createSettlementTerrainHeightSampler(corner, { cellX: 0, cellZ: 0 }, 1);
  assert.equal(heightAt(0.5, 0.5), 0, 'the split runs from the low corner to the high one');
  assert.equal(heightAt(0.75, 0.25), 0.5);
  assert.equal(heightAt(0.25, 0.75), 0);
});

test('7. Road crossroads & square boundaries: interior junctions flatten road crown smoothly', () => {
  const streets = [
    { kind: 'main', avenue: false, width: 6, points: [[-30, 0], [30, 0]] },
    { kind: 'main', avenue: false, width: 6, points: [[0, -30], [0, 30]] },
  ];
  const junctions = findStreetJunctions(streets);
  assert.ok(junctions.some(([x, z]) => Math.hypot(x, z) < 0.1), 'must detect interior crossroads at (0,0)');

  const plan = {
    profile: { rank: 2, radius: 60 },
    squareRadius: 12,
    squares: [],
    streets,
    buildings: [],
    approaches: [],
  };
  const layers = drainJob(settlementPavingJob(plan, () => 10, { earth: 4, cobble: 4, flagstone: 4 }));
  const cobble = layers.find((l) => l.kind === 'cobble');
  assert.ok(cobble);
  let maxCrossroadsDelta = 0;
  let maxMidStreetLift = 0;
  for (let i = 0; i < cobble.positions.length; i += 3) {
    const x = cobble.positions[i];
    const y = cobble.positions[i + 1];
    const pz = -cobble.positions[i + 2];
    const d = Math.hypot(x, pz);
    if (d < 1.2) maxCrossroadsDelta = Math.max(maxCrossroadsDelta, Math.abs(y - 10.06));
    if (d > 12 && d < 22) maxMidStreetLift = Math.max(maxMidStreetLift, y - 10.06);
  }
  assert.ok(maxCrossroadsDelta < 1e-3, `interior crossroads must flatten crown, got delta ${maxCrossroadsDelta}`);
  assert.ok(maxMidStreetLift > 0.015, 'mid-street cobble must retain road crown away from junctions');
});

test('8-10. Strict comparison, traversal validation, and performance acceptance gates reject violations', () => {
  const baseShot = {
    name: 'main-street-midday-D00',
    condition: 'midday',
    mode: 'D00',
    captured: true,
    telemetry: {
      worldSeed: 918273,
      configHash: 'aabbccdd11223344',
      architectureGrammarHash: '12345678',
      fps: 72,
      p95FrameMs: 14.2,
      p99FrameMs: 18.0,
      resolvedCamera: { x: 10, y: 12, z: -20, yaw: 1.0, pitch: 0.04, fov: 68, mode: 'player' },
      lightingState: { hour: 12, weatherMode: 'off', weatherIntensity: 0 },
      qualityProfile: { postPreset: 'balanced', renderPath: 'god-rays', contactOcclusion: true },
    },
  };
  const baselineReport = { burgId: 18, viewport: { width: 2560, height: 1440 }, shots: [baseShot] };

  // Identical shot passes strict comparison.
  assert.deepEqual(validateStrictComparison(structuredClone(baseShot), baseShot, { baselineReport, burgId: 18, viewport: baselineReport.viewport }), []);

  // Changed pitch, FOV, configHash, renderPath, or missing seed all fail.
  const badPitch = structuredClone(baseShot);
  badPitch.telemetry.resolvedCamera.pitch = 0.25;
  assert.ok(validateStrictComparison(badPitch, baseShot, { baselineReport, burgId: 18, viewport: baselineReport.viewport }).length > 0);

  const badFov = structuredClone(baseShot);
  badFov.telemetry.resolvedCamera.fov = 55;
  assert.ok(validateStrictComparison(badFov, baseShot, { baselineReport, burgId: 18, viewport: baselineReport.viewport }).length > 0);

  const badHash = structuredClone(baseShot);
  badHash.telemetry.configHash = 'deadbeef00000000';
  assert.ok(validateStrictComparison(badHash, baseShot, { baselineReport, burgId: 18, viewport: baselineReport.viewport }).length > 0);

  const missingSeed = structuredClone(baseShot);
  delete missingSeed.telemetry.worldSeed;
  assert.ok(validateStrictComparison(missingSeed, baseShot, { baselineReport, burgId: 18, viewport: baselineReport.viewport }).some((m) => m.includes('worldSeed')));

  // Blocked traversal fails correctnessPassed & acceptancePassed.
  const blockedGates = evaluateSettlementLabGates({
    expectedShotCount: 1,
    diagnosticModes: [],
    errors: { count: 0 },
    startupMs: 12000,
    shots: [baseShot],
    traversal: { distanceTravelled: 1.2, minRequiredDistance: 12, blocked: true, fps: 75, p95FrameMs: 14, p99FrameMs: 18 },
  });
  assert.equal(blockedGates.capturePassed, true);
  assert.equal(blockedGates.correctnessPassed, false);
  assert.equal(blockedGates.acceptancePassed, false);

  // Performance budget violation fails performancePassed & acceptancePassed.
  const slowShot = structuredClone(baseShot);
  slowShot.telemetry.fps = 48.4;
  slowShot.telemetry.p95FrameMs = 24.6;
  const slowGates = evaluateSettlementLabGates({
    expectedShotCount: 1,
    diagnosticModes: [],
    errors: { count: 0 },
    startupMs: 39000,
    shots: [slowShot],
  });
  assert.equal(slowGates.capturePassed, true);
  assert.equal(slowGates.performancePassed, false);
  assert.equal(slowGates.acceptancePassed, false);
});

test('11. Large-city foundation planning yields incrementally and caches results', () => {
  const buildings = Array.from({ length: 120 }, (_, i) => ({
    kind: 'house',
    x: (i % 12) * 14,
    z: Math.floor(i / 12) * 14,
    width: 10,
    depth: 8,
    yaw: 0,
    pad: 20,
    front: [(i % 12) * 14, Math.floor(i / 12) * 14 + 6],
    door: { x: 0, z: 4 },
  }));
  const plan = { buildings };
  const heightAt = (_x, z) => 20 - (z % 14) * 0.08;
  const job = planBuildingFoundationsJob(plan, heightAt);
  let yields = 0;
  let step = job.next();
  while (!step.done) {
    yields += 1;
    step = job.next();
  }
  assert.ok(yields >= 10, `expected incremental yields for 120 buildings, got ${yields}`);
  assert.equal(planBuildingFoundations(plan, heightAt), step.value, 'subsequent call must return cached spec');
});

test('Determinism, plan version, no reversed smoothstep, and weedTuft geometry', () => {
  // The layout number, then a key of the building shares in config/region-peoples.yaml.
  assert.match(SETTLEMENT_PLAN_VERSION, /^39:[0-9a-f]{8}:[0-9a-f]{8}:[0-9a-f]{8}$/);
  const settlement = { id: 18, name: 'Cyvazin', cellX: 100, cellZ: 200, population: 1200, capital: 0, port: 0, citadel: 0, walls: 1, plaza: 1, temple: 0, shanty: 0, culture: 1 };
  const planA = planSettlement({ settlement, worldSeed: 918273, routeBearings: [0.3, 3.4], sampleHeight: () => 14, isBuildable: () => true });
  const planB = planSettlement({ settlement, worldSeed: 918273, routeBearings: [0.3, 3.4], sampleHeight: () => 14, isBuildable: () => true });
  assert.deepEqual(planA, planB);
  assert.ok(planA.buildings.every((b) => b.grammar && typeof b.grammar.wealthTier === 'string'));

  for (const rel of ['../src/render/materials/townGrade.js', '../src/render/materials/townWeathering.js']) {
    const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
    for (const match of src.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/g)) {
      assert.ok(Number(match[1]) < Number(match[2]), `reversed smoothstep(${match[1]}, ${match[2]}) in ${rel}`);
    }
  }

  assert.equal(SETTLEMENT_TRIM.weedTuft.variants, 3);
  const trim = planTrim({ buildings: planA.buildings.slice(0, 5), fields: [], occupancy: { isBuildable: () => true }, random: () => 0.3 });
  assert.ok(trim.some((p) => p.kind === 'weedTuft'));
  for (let variant = 0; variant < 3; variant += 1) {
    const parts = createSettlementTrimParts({ kind: 'weedTuft', variant, style: { style: 'granite' } });
    assert.equal(parts.length, 1);
    assert.equal(parts[0].material.side, THREE.DoubleSide);
    parts[0].geometry.dispose();
    parts[0].material.dispose();
  }
});

test('Backlog P2: YAML architectural grammar, contour-refined lanes, pedestrian alleys, and baked cavity AO', () => {
  const grammarDoc = yaml.load(readFileSync(new URL('../config/settlement-architecture-grammar.yaml', import.meta.url), 'utf8'));
  assert.deepEqual(resolveArchitectureGrammarConfig(grammarDoc), DEFAULT_ARCHITECTURE_GRAMMAR);
  assert.throws(() => resolveArchitectureGrammarConfig({ ...grammarDoc, wealthTiers: { ...grammarDoc.wealthTiers, poor: { ...grammarDoc.wealthTiers.poor, roofForms: ['unsupported-roof'] } } }));

  const smithyGrammar = resolveBuildingGrammar({ kind: 'smithy', x: 10, z: 10 }, { rank: 2, radius: 100 }, () => 0.4);
  const nobleGrammar = resolveBuildingGrammar({ kind: 'chapel', x: 0, z: 0 }, { rank: 3, radius: 120 }, () => 0.4);
  assert.equal(smithyGrammar.chimneyStyle, 'forge-flue');
  assert.equal(nobleGrammar.wealthTier, 'noble');
  assert.ok(nobleGrammar.maintenance > smithyGrammar.maintenance);

  // Contour refinement bends sloped secondary lanes while keeping canonical main roads & endpoints untouched.
  const mainRoad = { kind: 'main', width: 5.5, points: [[0, 0], [15, 0], [30, 0]] };
  const slopedLane = { kind: 'lane', width: 3.2, points: [[0, 10], [15, 10], [30, 10]] };
  const refined = contourRefineLanes([mainRoad, slopedLane], (x, z) => x * 0.25 + z * 0.1, () => true);
  assert.deepEqual(refined[0].points, mainRoad.points, 'canonical Azgaar main road must stay untouched');
  assert.deepEqual(refined[1].points[0], slopedLane.points[0], 'lane start endpoint must stay fixed');
  assert.deepEqual(refined[1].points[2], slopedLane.points[2], 'lane end endpoint must stay fixed');
  assert.deepEqual(refined[1].points, slopedLane.points, 'reject deflection that worsens maximum road grade');

  // Pedestrian alleys generated for rank >= 2 towns clear of squares.
  const alleys = planPedestrianAlleys({
    streets: [{ kind: 'ring', width: 4.5, points: [[25, 0], [25, 25], [0, 25]] }],
    squares: [{ x: 0, z: 0, radius: 14 }],
    profile: { rank: 2, radius: 80 },
    isBuildable: () => true,
    random: () => 0.4,
  });
  assert.ok(alleys.length >= 1 && alleys[0].kind === 'alley' && alleys[0].width === 2.4);

  // Cavity visibility is independent of material eave and foot shading.
  const box = new THREE.BoxGeometry(6, 4, 6);
  box.translate(0, 2, 0);
  const ao = bakeArchitecturalVertexAo(box);
  assert.ok(ao instanceof Float32Array && ao.length === box.attributes.position.count);
  assert.ok(ao.every((v) => v >= 0 && v <= 1.0));
  assert.ok(ao.every((v) => v === 1), 'an isolated convex box must not acquire cavity darkening');
  box.dispose();
});


test('Generated-house architecture reaches the worker recipe and produces distinct roof geometry', () => {
  const style = SETTLEMENT_STYLES[0];
  const traits = { roofForm: 'gable', wallLayering: 'plaster-timber', chimneyStyle: 'stone-stack' };
  const gable = generatedHouseArchitecture('house', 0, traits);
  const hip = generatedHouseArchitecture('house', 0, { ...traits, roofForm: 'hip' });
  assert.notEqual(architecturePoolSuffix(gable), architecturePoolSuffix(hip));
  const recipe = normalizeProceduralRecipe(buildingRecipe(style, 'house', 0, { architecture: hip }));
  assert.deepEqual(recipe.houseArchitecture, hip);
  const a = buildSettlementMeshData(style, 'house', 0, gable).data.near.filter((part) => part.slot === 'roof');
  const b = buildSettlementMeshData(style, 'house', 0, hip).data.near.filter((part) => part.slot === 'roof');
  assert.ok(a.length && b.length);
  assert.notDeepEqual(a.map((part) => part.attributes.position.array), b.map((part) => part.attributes.position.array));
  assert.ok(a.every((part) => part.attributes.bakedAo?.array.length === part.attributes.position.array.length / 3));
});

test('Release gates reject absent required telemetry and review', () => {
  const report = { releaseAcceptance: true, expectedShotCount: 1, errors: { count: 0 },
    startupMs: 10000, shots: [{ name: 'main', mode: 'D00', captured: true, telemetry: { fps: 70 } }] };
  const gates = evaluateSettlementLabGates(report);
  assert.equal(gates.performancePassed, false);
  assert.equal(gates.correctnessPassed, false);
  assert.equal(gates.acceptancePassed, false);
});

test('Blocked stair flights are not emitted or reserved', () => {
  const building = { kind: 'house', x: 0, z: 0, width: 10, depth: 8, yaw: 0, pad: 22.4, front: [0, 6], door: { x: 0, z: 4 } };
  const heightAt = (_x, z) => z >= 3.5 ? 20 : 22.4 - Math.max(0, z + 4) * 0.3;
  const plan = planBuildingFoundations({ buildings: [building] }, heightAt, {
    canPlace: () => false,
    reserve: () => assert.fail('blocked stairs must not be reserved'),
  });
  assert.equal(plan.steps.length, 0);
  assert.deepEqual(plan.unresolvedEntrances, [0]);
});

test('Release gate rejects unresolved entrances even after visual approval', () => {
  const scenes = [...SETTLEMENT_LAB_SCENE_IDS];
  const conditions = Object.keys(SETTLEMENT_LAB_CONDITIONS);
  const diagnosticModes = SETTLEMENT_LAB_DIAGNOSTIC_MODES.filter((mode) => mode !== 'D00');
  const telemetry = { frames: 120, fps: 70, p95FrameMs: 15, p99FrameMs: 20, gpuFrameMs: 10, gpuSampleCount: 8, memory: { rendererTotalBytes: 1024 } };
  const shot = (scene, condition, mode) => ({ name: `${scene}-${condition}-${mode}`, scene, condition, mode, captured: true, imageSha256: 'a'.repeat(64), telemetry });
  const shots = scenes.flatMap((scene) => conditions.map((condition) => shot(scene, condition, 'D00')));
  for (const mode of diagnosticModes) shots.push(shot(scenes[0], conditions[0], mode));
  const report = {
    releaseAcceptance: true,
    source: { sourceSha: 'abc', dirtyFiles: [] },
    sourceAfterCapture: { sourceSha: 'abc', dirtyFiles: [] },
    scenes, conditions, diagnosticModes, diagnosticScene: scenes[0],
    viewport: { width: 2560, height: 1440 }, adapter: { backend: 'webgpu', fallback: false },
    expectedShotCount: shots.length,
    startupMs: 10000,
    errors: { count: 0 },
    foundationStatus: { unresolvedEntrances: [0], unresolvedAccessRoutes: [] },
    shots,
    traversal: { distanceTravelled: 20, durationSeconds: 30, ...telemetry },
    captureFingerprint: 'example',
    visualReview: { approved: true, reviewer: 'QA', fingerprint: 'example' },
  };
  const gates = evaluateSettlementLabGates(report);
  assert.equal(gates.capturePassed, true);
  assert.equal(gates.visualReviewPassed, true);
  assert.equal(gates.correctnessPassed, false);
  assert.equal(gates.acceptancePassed, false);
  report.foundationStatus.unresolvedEntrances = [];
  assert.equal(evaluateSettlementLabGates(report).acceptancePassed, true);
  report.foundationStatus.unresolvedAccessRoutes = [1];
  assert.equal(evaluateSettlementLabGates(report).correctnessPassed, false);
  report.foundationStatus.unresolvedAccessRoutes = [];
  report.shots[1] = report.shots[0];
  assert.equal(evaluateSettlementLabGates(report).capturePassed, false);
});

test('Mono-pitch roofs have a single slope and preserve both wall lines in either orientation', () => {
  for (const axis of ['x', 'z']) {
    const roof = createRoofSurface({ x0: -4, x1: 4, z0: -3, z1: 3, axis, wallTop: 5, rise: 2, shed: true });
    const sample = (c) => {
      const [x, , z] = roof.toWorld(0, 0, c);
      return roof.heightAt(x, z);
    };
    assert.equal(sample(-roof.halfDepth), 5);
    assert.equal(sample(0), 6);
    assert.equal(sample(roof.halfDepth), 7);
    assert.ok(sample(-roof.eaves) < 5 && sample(roof.eaves) > 7);
    assert.equal(roof.hipRun, 0);
  }
});

test('Cavity field responds to nearby geometry and ignores non-structural slots', () => {
  const part = { slot: 'stone', attributes: { position: { array: new Float32Array([0.55, 0.1, 0.1, 0.55, 0.2, 0.1, 0.55, 0.1, 0.2]) } }, index: null };
  const field = createArchitecturalOcclusionField([part]);
  assert.ok(field.sample(0.1, 0.1, 0.1, 1, 0, 0) < 1);
  assert.equal(field.sample(0.1, 0.1, 0.1, -1, 0, 0), 1);
  assert.equal(createArchitecturalOcclusionField([{ ...part, slot: 'foliage' }]).sample(0.1, 0.1, 0.1, 1, 0, 0), 1);
});

test('All later occupancy-based decorations respect the actual offset entrance', () => {
  const building = { kind: 'house', x: 10, z: -10, width: 10, depth: 8, yaw: Math.PI / 2, front: [18, -10], door: { x: 2, z: 3, width: 1.2 } };
  const [x, z] = doorPlanPosition(building);
  assert.ok(Math.abs(x - 13) < 1e-9 && Math.abs(z + 12) < 1e-9);
  const access = doorAccessRect(building);
  const occupancy = new SettlementOccupancy({ streets: [], sampleHeight: () => 10, isBuildable: () => true });
  occupancy.reserveAccess(access);
  assert.equal(occupancy.conflict(rect(access.x, access.z, 1, 1, 0)), 'access');
  assert.equal(occupancy.conflict(rect(-30, -30, 1, 1, 0)), null);
});

test('GPU visual capture rejects stale and duplicate timestamp results', () => {
  const profiler = { latestSample: { timestamp: 9, totalMs: 99 } };
  const window = new GpuVisualSampleWindow(profiler, () => 10);
  window.observe();
  profiler.latestSample = { timestamp: 9, totalMs: 98 };
  window.observe();
  profiler.latestSample = { timestamp: 11, totalMs: 5 };
  window.observe();
  window.observe();
  profiler.latestSample = { timestamp: 12, totalMs: 9 };
  window.observe();
  assert.equal(window.summary().gpuSampleCount, 2);
  assert.equal(window.summary().gpuFrameMs, 9);
  assert.equal(new GpuVisualSampleWindow(null, () => 10).summary().gpuFrameMs, null);
});

test('House LOD must keep timber and roof envelopes and save at least 15 percent of triangles', () => {
  const part = (slot, triangles, offset = 0) => ({
    slot, attributes: { position: { array: new Float32Array([offset, 0, 0, 4 + offset, 3, 4]) } },
    index: new Uint32Array(triangles * 3),
  });
  const near = [part('wood', 1200), part('roof', 800)];
  assert.equal(needsHouseLod(near), true);
  assert.equal(evaluateHouseLod(near, [part('wood', 300), part('roof', 300)]).accepted, true);
  assert.equal(evaluateHouseLod(near, [part('roof', 300)]).reason, 'structural-wood');
  assert.equal(evaluateHouseLod(near, [part('wood', 300), part('roof', 300, 0.5)]).reason, 'envelope');
  assert.equal(evaluateHouseLod(near, near).reason, 'triangle-savings');
});

test('Hillside pad adjustment is bounded and leaves flat plots and landmarks intact', () => {
  const building = { kind: 'house', x: 0, z: 0, width: 4, depth: 4, yaw: 0, pad: 12, front: [0, 6], door: { x: 0, z: 2 } };
  assert.equal(entranceAdjustedPad(building, (_x, z) => 12 - z * 0.3), 11.25);
  assert.equal(entranceAdjustedPad(building, (_x, z) => 12 + z * 0.3), 12.75);
  assert.equal(entranceAdjustedPad(building, () => 12), 12);
  assert.equal(entranceAdjustedPad({ ...building, kind: 'keep' }, (_x, z) => 12 - z * 0.3), 12);
  assert.equal(entranceAdjustedPad(building, () => NaN), 12);
});

test('Uphill entrances are not silently marked accessible', () => {
  const building = { kind: 'house', x: 0, z: 0, width: 8, depth: 6, yaw: 0, pad: 10, front: [0, 8], door: { x: 0, z: 3 } };
  const plan = planBuildingFoundations({ buildings: [building] }, () => 11);
  assert.deepEqual(plan.unresolvedEntrances, [0]);
  assert.equal(plan.steps.length, 0);
});

test('Entrance routes follow the actual lower stair exit and omit unresolved entrances', () => {
  const building = { kind: 'house', x: 0, z: 0, width: 8, depth: 6, yaw: 0, front: [0, 8], door: { x: 1, z: 3 } };
  const buildings = [building, { ...building, x: 20, front: [20, 8] }];
  const routes = settlementEntranceRoutes(buildings, { steps: [{ buildingIndex: 0, exit: [-4, 6] }], unresolvedEntrances: [1] });
  assert.deepEqual(routes.get(0), [[-4, 6], [0, 8]]);
  assert.equal(routes.has(1), false);
  const corridor = accessCorridorRect(...routes.get(0), 2.2);
  assert.equal(corridor.x, -2);
  assert.equal(corridor.z, 7);
  assert.ok(Math.abs(corridor.halfDepth - Math.hypot(4, 2) / 2) < 1e-9);
});
