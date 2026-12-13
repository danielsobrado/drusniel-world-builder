import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRefinedOceanMesh } from '../src/editor/water/OceanMeshTopology.js';
import { oceanMeshCapacity, resolveOceanMesh, selectOceanRefinement } from '../src/editor/water/OceanMeshPolicy.js';
import { OceanMeshRefinement } from '../src/editor/stylized/OceanMeshRefinement.js';
import { OCEAN_FFT_STATE } from '../src/editor/water/fft/OceanFftRuntime.js';
import { seaStateUniforms } from '../src/editor/water/seaState.js';

test('refinement covers the plane with positive triangles and exact coarse boundary edges', () => {
  for (const n of [1, 2, 8, 64]) {
    const worldSize = n * 2;
    const { positions, indices, uvs } = buildRefinedOceanMesh(n, worldSize);
    const vertexCount = positions.length / 3;
    assert.equal(vertexCount, (2 * n + 1) ** 2 - 4 * n);
    assert.equal(indices.length / 3, 8 * n * n - 4 * n);
    const edges = new Map();
    const edge = (a, b) => {
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    };
    let area = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = indices.subarray(i, i + 3);
      assert.ok(a < vertexCount && b < vertexCount && c < vertexCount);
      const ax = positions[3 * a], ay = positions[3 * a + 1];
      const cross = (positions[3 * b] - ax) * (positions[3 * c + 1] - ay)
        - (positions[3 * b + 1] - ay) * (positions[3 * c] - ax);
      assert.ok(cross > 0);
      area += cross / 2;
      edge(a, b); edge(b, c); edge(c, a);
    }
    assert.equal(area, worldSize ** 2);
    let boundary = 0;
    for (const [key, count] of edges) {
      assert.ok(count === 1 || count === 2);
      if (count === 2) continue;
      boundary++;
      const [a, b] = key.split(':').map(Number);
      assert.equal(Math.hypot(positions[3 * a] - positions[3 * b],
        positions[3 * a + 1] - positions[3 * b + 1]), 2);
      assert.ok([a, b].every(v => Math.abs(positions[3 * v]) === worldSize / 2
        || Math.abs(positions[3 * v + 1]) === worldSize / 2));
    }
    assert.equal(boundary, 4 * n);
    for (let i = 0; i < vertexCount; i++) {
      assert.equal(uvs[2 * i], positions[3 * i] / worldSize + 0.5);
      assert.equal(uvs[2 * i + 1], positions[3 * i + 1] / worldSize + 0.5);
    }
  }
});

test('refinement uses 32-bit indices only when required', () => {
  assert.ok(buildRefinedOceanMesh(64, 128).indices instanceof Uint16Array);
  assert.ok(buildRefinedOceanMesh(128, 256).indices instanceof Uint32Array);
  assert.throws(() => buildRefinedOceanMesh(129, 256));
});

test('selection has entry and exit hysteresis, deterministic ranking and hard caps', () => {
  const settings = resolveOceanMesh({ enabled: true });
  assert.equal(oceanMeshCapacity(settings, 'medium'), 0);
  assert.equal(oceanMeshCapacity(settings, 'high'), 2);
  assert.equal(oceanMeshCapacity(resolveOceanMesh(), 'ultra'), 0);
  const candidates = [
    { id: 5, distance: 81, eligible: true, refined: true },
    { id: 3, distance: 81, eligible: true, refined: false },
    { id: 2, distance: 74, eligible: true, refined: false },
    { id: 1, distance: 5, eligible: false, refined: false },
    { id: 0, distance: 113, eligible: true, refined: true },
    { id: 4, distance: 74, eligible: true, refined: false },
  ];
  assert.deepEqual(selectOceanRefinement(candidates, settings, 2), [5, 2]);
  assert.throws(() => resolveOceanMesh({ exitMeters: 80 }));
  assert.throws(() => resolveOceanMesh({ highMaxChunks: 4, ultraMaxChunks: 2 }));
});

function refinementFixture() {
  const descriptor = {};
  const slot = {
    oceanRefinementEligible: true, oceanRefined: true, oceanRefinementWeight: { value: 1 },
    terrainSlot: { descriptor }, mesh: { visible: true, position: { x: 0, z: 0 } },
    setOceanRefinement(source, weight = 1) {
      this.oceanRefined = Boolean(source);
      this.oceanRefinementWeight.value = source ? weight : 0;
    },
  };
  const runtime = { state: OCEAN_FFT_STATE.ACTIVE };
  const cancelled = [];
  const drawPreparation = {
    settings: { enabled: true }, disposed: false,
    geometryStatus: () => 'idle', cancelGeometry: mesh => cancelled.push(mesh),
  };
  const terrainView = { chunkSize: 8, chunkWorldSize: 16, drawPreparation,
    stylizedSurface: { oceanFft: { runtime, binding: { geometryFields: {}, geometryAvailable: { value: 0 } } } } };
  const refinement = new OceanMeshRefinement(terrainView, resolveOceanMesh({ enabled: true }), {}, 2);
  refinement.active.add(slot);
  refinement.progress.set(slot, 1);
  refinement.wanted = [{ slot, descriptor }];
  refinement.preparing = { slot, descriptor };
  refinement.lastTimestamp = 0;
  const camera = { position: { x: 0, y: seaStateUniforms.seaLevel.value, z: 0 } };
  return { refinement, slot, runtime, drawPreparation, cancelled, camera };
}

test('terminal FFT failure cancels preparation and returns active ocean meshes to coarse topology', () => {
  const { refinement, slot, runtime, cancelled, camera } = refinementFixture();
  try {
    runtime.state = OCEAN_FFT_STATE.FAILED;
    refinement.update(100, camera, [slot]);
    assert.deepEqual(cancelled, [slot.mesh]);
    assert.equal(refinement.preparing, null);
    assert.deepEqual(refinement.wanted, []);
    assert.ok(slot.oceanRefinementWeight.value < 1);
    for (let time = 200; time <= 600; time += 100) refinement.update(time, camera, [slot]);
    assert.equal(slot.oceanRefined, false);
    assert.equal(refinement.active.size, 0);
    assert.equal(refinement.source, null);
    runtime.state = OCEAN_FFT_STATE.READY;
    assert.equal(refinement.canRefine(), true);
  } finally { refinement.dispose(); }
});

test('refinement waits through recoverable FFT suspension but not a disabled draw scheduler', () => {
  const { refinement, runtime, drawPreparation, slot, cancelled, camera } = refinementFixture();
  try {
    runtime.state = OCEAN_FFT_STATE.SUSPENDED;
    assert.equal(refinement.canRefine(), true);
    drawPreparation.settings.enabled = false;
    refinement.update(100, camera, [slot]);
    assert.equal(refinement.canRefine(), false);
    assert.deepEqual(cancelled, [slot.mesh]);
    assert.equal(refinement.preparing, null);
    drawPreparation.settings.enabled = true;
    assert.equal(refinement.canRefine(), true);
    drawPreparation.disposed = true;
    assert.equal(refinement.canRefine(), false);
  } finally { refinement.dispose(); }
});
