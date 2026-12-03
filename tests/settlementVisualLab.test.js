import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import {
  GOLDEN_STREET_SHORTCUT_SCENES,
  SETTLEMENT_LAB_CONDITIONS,
  SETTLEMENT_LAB_DIAGNOSTIC_MODES,
  SETTLEMENT_LAB_SCENE_IDS,
  resolveSettlementLabPoses,
  yawBetween,
} from '../src/editor/performance/qa/SettlementVisualLabPoses.js';
import { resolveWscDiagnosticMode } from '../src/editor/performance/qa/wscDiagnosticModes.js';
import { WorldVisualDiagnostics } from '../src/editor/performance/qa/WorldVisualDiagnostics.js';

function createSyntheticPlan() {
  return {
    id: 18,
    name: 'Cyvazin',
    squareRadius: 18,
    squares: [{ x: 0, z: 0, radius: 18, kind: 'plain', name: 'Market Square' }],
    streets: [
      { kind: 'main', avenue: false, points: [[0, 0], [45, 20], [90, 40]] },
      { kind: 'lane', avenue: false, points: [[15, -5], [22, -25], [30, -45]] },
    ],
    approaches: [
      { points: [[92, 41], [115, 51], [145, 64]], halfWidths: [7.5, 5.5, 4.0] },
    ],
    buildings: [
      { kind: 'house', x: 28, z: 18, width: 10, depth: 8, yaw: 0.4, front: { x: 30, z: 12 }, door: { x: 0, z: 4 } },
      { kind: 'tavern', x: -18, z: -24, width: 12, depth: 9, yaw: 1.1, front: { x: -12, z: -20 }, door: { x: 0, z: 4.5 } },
      { kind: 'gatehouse', x: 90, z: 40, width: 12, depth: 8, yaw: 0.4, front: null, door: null },
    ],
  };
}

test('resolveSettlementLabPoses deterministically produces all 8 canonical settlement scenes', () => {
  const settlement = { id: 18, name: 'Cyvazin', cellX: 100, cellZ: 200 };
  const plan = createSyntheticPlan();
  const sampleHeight = (px, pz) => (px < 0 ? 18 + (px + pz) * 0.25 : 12);

  const first = resolveSettlementLabPoses({ settlement, plan, tileSize: 2, sampleHeight });
  const second = resolveSettlementLabPoses({ settlement, plan, tileSize: 2, sampleHeight });
  assert.deepEqual(first, second, 'poses must be strictly deterministic');

  for (const sceneId of SETTLEMENT_LAB_SCENE_IDS) {
    const pose = first[sceneId];
    assert.ok(pose, `missing scene pose ${sceneId}`);
    assert.equal(pose.id, sceneId);
    assert.equal(pose.burgId, 18);
    assert.ok(Number.isFinite(pose.x) && Number.isFinite(pose.z), `${sceneId} coordinates must be finite`);
    assert.ok(Number.isFinite(pose.yaw) && Number.isFinite(pose.pitch), `${sceneId} angles must be finite`);
  }

  assert.equal(first['rooftop-view'].mode, 'fly');
  assert.ok(first['rooftop-view'].heightAboveGround >= 18);
  assert.ok(first['hillside-settlement'].slopeSpreadMeters > 0);
  assert.equal(first['facade-closeup'].buildingKind, 'house');
  assert.ok(GOLDEN_STREET_SHORTCUT_SCENES.every((id) => SETTLEMENT_LAB_SCENE_IDS.includes(id)));
});

test('settlement lab conditions cover all 6 lighting and weather presets', () => {
  for (const id of ['morning', 'midday', 'sunset', 'night', 'overcast', 'rainy']) {
    const cond = SETTLEMENT_LAB_CONDITIONS[id];
    assert.ok(cond, `missing condition ${id}`);
    assert.ok(Number.isFinite(cond.hour));
    assert.equal(typeof cond.weather, 'string');
  }
});

test('all settlement lab diagnostic modes resolve and build materials cleanly (including D28-D30)', () => {
  for (const modeId of SETTLEMENT_LAB_DIAGNOSTIC_MODES) {
    const resolved = resolveWscDiagnosticMode(modeId);
    assert.equal(resolved.id, modeId);
    assert.equal(resolved.supported, true);
  }
  assert.equal(resolveWscDiagnosticMode('material-ao').id, 'D28');
  assert.equal(resolveWscDiagnosticMode('shadow-cascades').id, 'D29');
  assert.equal(resolveWscDiagnosticMode('mipmaps').id, 'D30');

  const scene = new THREE.Scene();
  const geom = new THREE.BoxGeometry(1, 1, 1);
  const aoTex = new THREE.DataTexture(new Uint8Array([180, 180, 180, 255]), 1, 1);
  const mat = new THREE.MeshStandardNodeMaterial({ aoMap: aoTex, aoMapIntensity: 0.9, map: aoTex });
  const mesh = new THREE.Mesh(geom, mat);
  scene.add(mesh);
  const diagnostics = new WorldVisualDiagnostics({
    config: { stylizedSurface: { sky: { shadowDistance: 120 } } },
    terrainView: { scene },
  });
  try {
    for (const modeId of ['D28', 'D29', 'D30']) {
      diagnostics.setMode(modeId);
      assert.notEqual(mesh.material, mat, `mode ${modeId} should swap material`);
      assert.ok(mesh.material.colorNode, `mode ${modeId} should build a colorNode`);
    }
    diagnostics.setMode('D00');
    assert.equal(mesh.material, mat, 'D00 must restore original material');
  } finally {
    diagnostics.dispose();
    geom.dispose();
    mat.dispose();
    aoTex.dispose();
  }
});

test('yawBetween aligns with Three.js camera -Z forward convention', () => {
  assert.ok(Math.abs(yawBetween(0, 0, 0, -10)) < 1e-6);
  assert.ok(Math.abs(yawBetween(0, 0, -10, 0) - Math.PI / 2) < 1e-6);
});
