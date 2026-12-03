import assert from 'node:assert/strict';
import test from 'node:test';
import { createSettlementTrimParts } from '../src/editor/world/settlements/view/SettlementTrimMesh.js';
import { settlementInteriorArrays } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { createInteriorMeshes } from '../src/editor/world/settlements/view/interior/InteriorMeshes.js';
import { createProceduralMedievalParts } from '../src/editor/workshop/ProceduralMedievalGenerator.js';
import { disposeModelParts } from '../src/editor/assets/modelParts.js';

function assertValidGeometry(geometry, label) {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  assert.ok(position && position.count > 0, `${label} has no vertices`);
  assert.ok(position.array.every(Number.isFinite), `${label} has non-finite positions`);
  assert.ok(normal && normal.count === position.count, `${label} lacks matching normals`);
  assert.ok(uv && uv.count === position.count, `${label} lacks matching UVs`);
}

test('Skyrim shopSign and awning trim emit multi-part PBR meshes with valid geometry', () => {
  const style = { style: 'granite' };
  for (let variant = 0; variant < 4; variant += 1) {
    const signParts = createSettlementTrimParts({ kind: 'shopSign', variant, style });
    assert.equal(signParts.length, 2, `shopSign variant ${variant} should emit wood + iron parts`);
    const slots = new Set(signParts.map((part) => part.material.userData.workshopSlot));
    assert.ok(slots.has('wood') && slots.has('metal'), 'shopSign should have wood and metal slots');
    for (const part of signParts) {
      assertValidGeometry(part.geometry, `shopSign-${variant}`);
      part.geometry.dispose();
      part.material.dispose();
    }
  }

  for (let variant = 0; variant < 3; variant += 1) {
    const awningParts = createSettlementTrimParts({ kind: 'awning', variant, style });
    assert.equal(awningParts.length, 4, `awning variant ${variant} should emit wood + iron + cloth + stone parts`);
    for (const part of awningParts) {
      assertValidGeometry(part.geometry, `awning-${variant}`);
      if (part.material.userData.workshopSlot === 'metal') {
        assert.ok(part.material.normalMap && part.material.roughnessMap && part.material.aoMap, 'iron trim should have PBR normal/ARM maps');
      }
      part.geometry.dispose();
      part.material.dispose();
    }
  }
});

test('exterior open doorway emits textured wood, stone, iron, and void batches', () => {
  const plan = {
    buildings: [{
      kind: 'house',
      variant: 0,
      x: 0,
      z: 0,
      yaw: 0,
      pad: 1,
      door: {
        x: 0,
        z: 3,
        face: 3.1,
        width: 1.1,
        height: 2.15,
        ceiling: 2.8,
        room: [-3, 3, -2.5, 2.5],
      },
    }],
  };
  const batches = settlementInteriorArrays(plan);
  assert.ok(Array.isArray(batches) && batches.length > 0, 'expected interior/exterior batches');
  const keys = new Set(batches.map((batch) => batch.materialKey));
  for (const required of ['exterior', 'exteriorWood', 'exteriorIron', 'exteriorStone']) {
    assert.ok(keys.has(required), `missing ${required} doorway batch`);
  }
  const meshes = createInteriorMeshes(batches, null);
  for (const mesh of meshes) {
    assertValidGeometry(mesh.geometry, mesh.name);
    if (mesh.userData.interiorKey.startsWith('exterior')) {
      assert.equal(mesh.receiveShadow, true, `${mesh.name} should receive shadows`);
    }
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});

test('upgraded Nordic lantern props generate valid stone, wood, metal, and glow parts', () => {
  for (const variant of ['lantern-post', 'wall-lantern', 'walk-lantern']) {
    const parts = createProceduralMedievalParts({ archetype: 'prop', variant, width: 2, depth: 1, height: 2.8, detail: 2, remesh: false });
    try {
      const slots = new Set(parts.map((part) => part.material.userData.workshopSlot));
      assert.ok(slots.has('metal') && slots.has('glow') && slots.has('wood'), `${variant} missing expected material slots`);
      for (const part of parts) {
        assertValidGeometry(part.geometry, variant);
        if (part.material.userData.workshopSlot === 'metal') {
          assert.ok(part.material.normalMap && part.material.roughnessMap && part.material.aoMap, `${variant} metal should have PBR maps`);
        }
        if (part.material.userData.workshopSlot === 'glow') {
          assert.ok(part.material.normalMap && part.material.roughnessMap, `${variant} glow glass should have PBR maps`);
        }
      }
    } finally {
      disposeModelParts(parts);
    }
  }
});
