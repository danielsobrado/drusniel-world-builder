import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import {
  DEFAULT_SETTLEMENT_VISUAL_QUALITY,
  resolveSettlementVisualQualityConfig,
} from '../src/config/SettlementVisualQualityConfig.js';
import {
  SettlementGroundBounce,
  TOWN_SHADOW_INTENSITY,
} from '../src/editor/world/settlements/view/SettlementGroundBounce.js';
import {
  FOUNDATION_SPEC,
  planBuildingFoundations,
  settlementFoundationJob,
} from '../src/editor/world/settlements/view/SettlementFoundationGeometry.js';
import { prepareSurfaceJob } from '../src/editor/world/settlements/view/SettlementPreparationJobs.js';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { planSettlement, SETTLEMENT_PLAN_VERSION } from '../src/editor/world/settlements/SettlementPlanner.js';
import { planDecor } from '../src/editor/world/settlements/SettlementDecor.js';
import { SettlementOccupancy } from '../src/editor/world/settlements/SettlementOccupancy.js';
import { planTrim, SETTLEMENT_TRIM } from '../src/editor/world/settlements/SettlementTrim.js';
import { createSettlementTrimParts } from '../src/editor/world/settlements/view/SettlementTrimMesh.js';
import { settlementPavingJob } from '../src/editor/world/settlements/paving/SettlementPavingGeometry.js';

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

test('Task 1: foundation geometry has outward wall normals and +Y cap across rotations, steep slopes, and narrow footprints', () => {
  const rotations = [0, Math.PI / 4, Math.PI / 2, Math.PI, -Math.PI / 2, 1.23];
  for (const yaw of rotations) {
    const building = { kind: 'house', x: 10, z: -8, width: 4.0, depth: 4.0, yaw, pad: 24, front: [10, -2], door: { x: 1.5, z: 2 } };
    const heightAt = (px, pz) => 24 - Math.hypot(px - 10, pz + 8) * 0.65;
    const planned = planBuildingFoundations({ buildings: [building] }, heightAt);
    assert.equal(planned.plinths.length, 1);
    assert.ok(planned.steps.length >= 1 && planned.steps.length <= FOUNDATION_SPEC.maxSteps);
    for (const step of planned.steps) {
      assert.ok(step.depth >= 0.38, 'step tread must be walkable');
      assert.ok(Math.abs(step.localX) <= planned.plinths[0].halfW, 'step must stay clamped within narrow footprint');
      assert.ok(step.bottomY < step.minGround, 'step footing must penetrate into downhill terrain');
    }
    const arrays = drainJob(settlementFoundationJob({ buildings: [building] }, heightAt));
    assert.ok(arrays && arrays.footHeights instanceof Float32Array);
    drainJob(prepareSurfaceJob(arrays, true));
    assert.equal(arrays.normals.length, arrays.positions.length);
    const p = planned.plinths[0];
    const plinthCenter = new THREE.Vector3(p.x, (p.bottomY + (p.topY - FOUNDATION_SPEC.capHeight)) * 0.5, -p.z);
    assertOutwardBoxWinding(arrays, plinthCenter, 0, 10);
  }
});

test('Task 2: SETTLEMENT_PLAN_VERSION is bumped and independent RNG streams isolate buildings from trim/decor changes', () => {
  assert.equal(SETTLEMENT_PLAN_VERSION, 20);
  const settlement = { id: 18, name: 'Cyvazin', cellX: 100, cellZ: 200, population: 1200, capital: 0, port: 0, citadel: 0, walls: 1, plaza: 1, temple: 0, shanty: 0, culture: 1 };
  const planA = planSettlement({ settlement, worldSeed: 918273, routeBearings: [0.3, 3.4], sampleHeight: () => 14, isBuildable: () => true });
  const planB = planSettlement({ settlement, worldSeed: 918273, routeBearings: [0.3, 3.4], sampleHeight: () => 14, isBuildable: () => true });
  assert.deepEqual(planA, planB, 'planSettlement must be strictly deterministic');

  // Calling planTrim with different ivy/weed streams must not alter shopSigns or wallStairs.
  let s1 = 0.2;
  let s2 = 0.8;
  const fixed = () => 0.35;
  const trim1 = planTrim({
    buildings: planA.buildings,
    fields: planA.fields,
    occupancy: { isBuildable: () => true },
    random: fixed,
    streams: { shop: fixed, stair: fixed, livestock: fixed, ivy: () => (s1 = (s1 + 0.17) % 1), weeds: () => (s1 = (s1 + 0.23) % 1) },
  });
  const trim2 = planTrim({
    buildings: planA.buildings,
    fields: planA.fields,
    occupancy: { isBuildable: () => true },
    random: fixed,
    streams: { shop: fixed, stair: fixed, livestock: fixed, ivy: () => (s2 = (s2 + 0.31) % 1), weeds: () => (s2 = (s2 + 0.41) % 1) },
  });
  assert.deepEqual(
    trim1.filter((p) => p.kind === 'shopSign' || p.kind === 'awning'),
    trim2.filter((p) => p.kind === 'shopSign' || p.kind === 'awning'),
    'retuning ivy/weed streams must not affect shop signs or awnings',
  );
});

test('Task 3: YAML config matches defaults, validates ranges, urban shadow respects overcast/night, and shaders have no reversed smoothstep', () => {
  const doc = yaml.load(readFileSync(new URL('../config/settlement-visual-quality.yaml', import.meta.url), 'utf8'));
  const resolved = resolveSettlementVisualQualityConfig(doc);
  assert.deepEqual(resolved, DEFAULT_SETTLEMENT_VISUAL_QUALITY);
  assert.throws(() => resolveSettlementVisualQualityConfig({ ...doc, schemaVersion: 2 }));
  assert.throws(() => resolveSettlementVisualQualityConfig({ ...doc, lighting: { ...doc.lighting, urbanShadowIntensity: 1.5 } }));

  const hemisphere = new THREE.HemisphereLight('#b4d2e2', '#696b53', 1);
  const directional = new THREE.DirectionalLight('#fff4dc', 2);
  const bounce = new SettlementGroundBounce(() => hemisphere, () => directional);

  // Clear daytime: boosts inside town, restores forest 0.45 outside.
  directional.shadow.intensity = 0.45;
  bounce.update({ distance: 10, radius: 100 });
  assert.ok(Math.abs(directional.shadow.intensity - TOWN_SHADOW_INTENSITY) < 1e-4);
  bounce.update({ distance: 500, radius: 100 });
  assert.ok(Math.abs(directional.shadow.intensity - 0.45) < 1e-4);

  // Soft overcast / night (< 0.25): must stay soft even inside town.
  directional.shadow.intensity = 0.12;
  bounce.update({ distance: 10, radius: 100 });
  assert.ok(Math.abs(directional.shadow.intensity - 0.12) < 1e-4);

  // Verify no reversed numeric smoothstep(a, b, ...) where a > b in townGrade/townWeathering.
  for (const rel of ['../src/render/materials/townGrade.js', '../src/render/materials/townWeathering.js']) {
    const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
    for (const match of src.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/g)) {
      assert.ok(Number(match[1]) < Number(match[2]), `reversed smoothstep(${match[1]}, ${match[2]}) in ${rel}`);
    }
  }
});

test('Task 4: road crown tapers to zero at junctions and street vignettes never obstruct streets or doorways', () => {
  const plan = {
    profile: { rank: 2 },
    squareRadius: 12,
    squares: [],
    streets: [{ kind: 'main', avenue: false, width: 6, points: [[0, 0], [0, 30]] }],
    buildings: [],
    approaches: [],
  };
  const layers = drainJob(settlementPavingJob(plan, () => 10, { earth: 4, cobble: 4, flagstone: 4 }));
  const cobble = layers.find((l) => l.kind === 'cobble');
  assert.ok(cobble);
  let maxY = -Infinity;
  let minY = Infinity;
  let endpointMaxDelta = 0;
  for (let i = 0; i < cobble.positions.length; i += 3) {
    const y = cobble.positions[i + 1];
    const pz = -cobble.positions[i + 2];
    if (y > maxY) maxY = y;
    if (y < minY) minY = y;
    if (pz <= 0.1 || pz >= 29.9) endpointMaxDelta = Math.max(endpointMaxDelta, Math.abs(y - 10.06));
  }
  assert.ok(maxY - minY > 0.04, 'mid-street crown relief expected');
  assert.ok(endpointMaxDelta < 1e-4, `road crown must taper to flat at junctions, got delta ${endpointMaxDelta}`);

  // Street vignettes must never intrude into roadway or doorway zone.
  const streets = [{ kind: 'main', width: 6, points: [[-30, 0], [30, 0]] }];
  const occupancy = new SettlementOccupancy({ streets, squares: [], isBuildable: () => true, sampleHeight: () => 10 });
  const buildings = [{ kind: 'tavern', x: 0, z: -8, width: 10, depth: 8, yaw: 0, front: [0, -3], door: { x: 0, z: 4 } }];
  const { props } = planDecor({
    profile: { rank: 2, radius: 60, market: false },
    occupancy,
    streets,
    squareRadius: 12,
    squares: [],
    buildings,
    fields: [],
    random: () => 0.3,
    vignetteRandom: () => 0.2,
  });
  for (const prop of props) {
    if (prop.kind === 'bench' || prop.kind === 'barrels' || prop.kind === 'cart') {
      assert.ok(Math.abs(prop.z) > 3.2, `street vignette ${prop.kind} at z=${prop.z} obstructed roadway`);
      assert.ok(Math.abs(prop.x) >= 1.5, `street vignette ${prop.kind} at x=${prop.x} obstructed doorway/steps`);
    }
  }
});

test('weedTuft settlement vegetation trim builds valid double-sided geometry for all variants', () => {
  assert.equal(SETTLEMENT_TRIM.weedTuft.variants, 3);
  for (let variant = 0; variant < 3; variant += 1) {
    const parts = createSettlementTrimParts({ kind: 'weedTuft', variant, style: { style: 'granite' } });
    assert.equal(parts.length, 1);
    assert.ok(parts[0].geometry.attributes.position.count > 12);
    assert.equal(parts[0].material.side, THREE.DoubleSide);
    parts[0].geometry.dispose();
    parts[0].material.dispose();
  }
});
