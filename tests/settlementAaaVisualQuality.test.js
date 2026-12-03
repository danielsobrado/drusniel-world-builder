import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import {
  SettlementGroundBounce,
  TOWN_SHADOW_INTENSITY,
} from '../src/editor/world/settlements/view/SettlementGroundBounce.js';
import { settlementFoundationJob } from '../src/editor/world/settlements/view/SettlementFoundationGeometry.js';
import { prepareSurfaceJob } from '../src/editor/world/settlements/view/SettlementPreparationJobs.js';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { planTrim, SETTLEMENT_TRIM } from '../src/editor/world/settlements/SettlementTrim.js';
import { createSettlementTrimParts } from '../src/editor/world/settlements/view/SettlementTrimMesh.js';
import { settlementPavingJob } from '../src/editor/world/settlements/paving/SettlementPavingGeometry.js';

test('SettlementGroundBounce deepens urban directional shadows while preserving country/forest base', () => {
  const hemisphere = new THREE.HemisphereLight('#b4d2e2', '#696b53', 1);
  const directional = new THREE.DirectionalLight('#fff4dc', 2);
  directional.shadow.intensity = 0.45;
  const bounce = new SettlementGroundBounce(() => hemisphere, () => directional);

  // Far outside town: stays at forest/country 0.45.
  bounce.update({ distance: 500, radius: 100 });
  assert.ok(Math.abs(directional.shadow.intensity - 0.45) < 1e-4);

  // Inside town center: rises to TOWN_SHADOW_INTENSITY (0.82).
  bounce.update({ distance: 10, radius: 100 });
  assert.ok(Math.abs(directional.shadow.intensity - TOWN_SHADOW_INTENSITY) < 1e-4);

  // Leaving town restores 0.45 cleanly.
  bounce.update(null);
  assert.ok(Math.abs(directional.shadow.intensity - 0.45) < 1e-4);
});

test('settlementFoundationJob builds retaining plinths and entry steps only on sloped building lots', () => {
  const plan = {
    buildings: [
      { kind: 'house', x: 0, z: 0, width: 10, depth: 8, yaw: 0, pad: 15, front: [0, 6], door: { x: 0, z: 4 } },
      { kind: 'house', x: 30, z: 0, width: 10, depth: 8, yaw: 0, pad: 12, front: [30, 6], door: { x: 0, z: 4 } },
      { kind: 'wall', x: -20, z: 0, width: 12, depth: 3, yaw: 0, pad: 15, front: null },
    ],
  };
  // Sloped around x=0 (drops to 13.0 on front/downhill side), flat around x=30 (12.0 everywhere).
  const heightAt = (px, pz) => (Math.abs(px) < 12 ? 15 - Math.max(0, pz + 2) * 0.35 : 12);
  const arrays = drainJob(settlementFoundationJob(plan, heightAt));
  assert.ok(arrays, 'expected foundation geometry for sloped building');
  assert.equal(arrays.kind, 'foundation');
  assert.ok(arrays.positions.length > 0 && arrays.indices.length > 0);
  drainJob(prepareSurfaceJob(arrays, true));
  assert.ok(arrays.normals instanceof Float32Array && arrays.normals.length === arrays.positions.length);
  assert.ok(arrays.boundingSphere && Number.isFinite(arrays.boundingSphere.radius));
  // Flat-only plan yields null.
  const flat = drainJob(settlementFoundationJob({ buildings: [plan.buildings[1]] }, () => 12));
  assert.equal(flat, null);
});

test('weedTuft settlement vegetation trim builds valid double-sided geometry for all variants', () => {
  assert.equal(SETTLEMENT_TRIM.weedTuft.variants, 3);
  const props = planTrim({
    buildings: [{ kind: 'house', x: 10, z: 10, width: 10, depth: 8, yaw: 0, front: [10, 16] }],
    fields: [],
    occupancy: { isBuildable: () => true },
    random: () => 0.3,
  });
  assert.ok(props.some((p) => p.kind === 'weedTuft'), 'planTrim should emit wall-foot weed tufts');
  for (let variant = 0; variant < 3; variant += 1) {
    const parts = createSettlementTrimParts({ kind: 'weedTuft', variant, style: { style: 'granite' } });
    assert.equal(parts.length, 1);
    assert.ok(parts[0].geometry.attributes.position.count > 12);
    assert.equal(parts[0].material.side, THREE.DoubleSide);
    parts[0].geometry.dispose();
    parts[0].material.dispose();
  }
});

test('paved cobble streets include cross-sectional crown above gutter stations', () => {
  const plan = {
    profile: { rank: 2 },
    squareRadius: 12,
    squares: [],
    streets: [{ kind: 'main', avenue: false, width: 6, points: [[0, 0], [0, 20]] }],
    buildings: [],
    approaches: [],
  };
  const layers = drainJob(settlementPavingJob(plan, () => 10, { earth: 4, cobble: 4, flagstone: 4 }));
  const cobble = layers.find((l) => l.kind === 'cobble');
  assert.ok(cobble);
  let maxY = -Infinity;
  let minY = Infinity;
  for (let i = 1; i < cobble.positions.length; i += 3) {
    if (cobble.positions[i] > maxY) maxY = cobble.positions[i];
    if (cobble.positions[i] < minY) minY = cobble.positions[i];
  }
  assert.ok(maxY - minY > 0.05, `expected road crown height relief (>0.05 m), got ${(maxY - minY).toFixed(4)} m`);
});
