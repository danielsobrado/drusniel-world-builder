import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';

import { createTerrainMediumMaterial } from '../src/editor/materials/TerrainMediumMaterial.js';
import { createTerrainFarMaterial } from '../src/editor/materials/TerrainFarMaterial.js';
import { createTerrainReflectionMaterial } from '../src/editor/materials/TerrainReflectionMaterial.js';
import { installOpaqueShadowColor } from '../src/render/shadows/OpaqueShadowColor.js';

function createDummyTexture(size = 4, type = THREE.UnsignedByteType) {
  const data = type === THREE.FloatType
    ? new Float32Array(size * size * 4)
    : new Uint8Array(size * size * 4);
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, type);
  tex.needsUpdate = true;
  return tex;
}

test('Medium and Far terrain materials preserve height displacement and mark opaque shadow color', () => {
  const tileTexture = createDummyTexture(4);
  const heightTexture = createDummyTexture(4, THREE.FloatType);
  const forestFloorTexture = createDummyTexture(4);

  const medium = createTerrainMediumMaterial({
    tileTexture,
    heightTexture,
    forestFloorTexture,
  });
  const far = createTerrainFarMaterial({
    tileTexture,
    heightTexture,
    forestFloorTexture,
  });
  const reflection = createTerrainReflectionMaterial({
    tileTexture,
    heightTexture,
  });

  assert.equal(medium.name, 'terrain-medium');
  assert.ok(medium.colorNode);
  assert.ok(medium.positionNode);
  assert.ok(medium.roughnessNode);
  assert.ok(medium.emissiveNode);
  assert.equal(medium.userData.opaqueShadowColor, true);

  assert.equal(far.name, 'terrain-far');
  assert.ok(far.colorNode);
  assert.ok(far.positionNode);
  assert.ok(far.roughnessNode);
  assert.equal(far.userData.opaqueShadowColor, true);

  assert.equal(reflection.name, 'terrain-reflection');
  assert.ok(reflection.colorNode);
  assert.ok(reflection.positionNode);

  // Verify installOpaqueShadowColor strips colorNode during shadow node lookup for terrain.
  let seenColorNodeDuringShadow = 'unset';
  const fakeRenderer = {
    _getShadowNodes(material) {
      seenColorNodeDuringShadow = material.colorNode;
      return { ok: true };
    },
  };
  installOpaqueShadowColor(fakeRenderer);
  fakeRenderer._getShadowNodes(medium);
  assert.equal(seenColorNodeDuringShadow, null);
  assert.ok(medium.colorNode);

  medium.dispose();
  far.dispose();
  reflection.dispose();
  tileTexture.dispose();
  heightTexture.dispose();
  forestFloorTexture.dispose();
});
