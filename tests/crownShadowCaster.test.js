import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { vec4 } from 'three/tsl';
import { buildShader, shaderTestRenderer } from '../test/helpers/buildShader.js';
import { createInstancedRenderers } from '../src/editor/stylized/lod/StylizedLodRuntime.js';
import { CROWN_SHADOW_SHAPE, crownLeafBounds, withCrownShadowCaster } from '../src/editor/stylized/forest/crownShadowCaster.js';

function prototype() {
  const trunk = new THREE.CylinderGeometry(0.3, 0.4, 6, 6);
  trunk.translate(0, 3, 0);
  const crown = new THREE.BoxGeometry(6, 4, 4);
  crown.translate(1, 7, 0);
  const material = new THREE.MeshStandardNodeMaterial();
  return [{ kind: 'trunk', geometry: trunk, material }, { kind: 'leaf', geometry: crown, material }];
}

function build(parts) {
  const [meshes] = createInstancedRenderers({ root: new THREE.Group(), partsByPrototype: [parts], capacity: 4,
    name: 'near', castShadow: true, tintLeaves: true });
  for (const mesh of meshes) mesh.count = 1;
  return meshes;
}

test('a crown casts one ellipsoid fitted inside its leaves, and the leaf cards cast nothing', () => {
  const owned = [];
  const parts = withCrownShadowCaster(prototype(), owned);
  assert.equal(parts.length, 3);
  assert.equal(owned.length, 2);
  const caster = parts[2];
  assert.equal(caster.kind, 'crownShadow');
  const box = caster.geometry.boundingBox;
  const leaves = crownLeafBounds(parts);
  const size = box.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.x / (6 * CROWN_SHADOW_SHAPE.horizontalFill) - 1) < 0.03);
  assert.ok(Math.abs(size.y / (4 * CROWN_SHADOW_SHAPE.verticalFill) - 1) < 0.03);
  assert.ok(box.getCenter(new THREE.Vector3()).distanceTo(leaves.getCenter(new THREE.Vector3())) < 0.05);

  const meshes = build(parts);
  assert.deepEqual(meshes.map(mesh => mesh.castShadow), [true, false, true]);
  assert.equal(meshes[2].material, caster.material);
  for (const resource of owned) resource.dispose();
});

test('a prototype without leaves gets no caster', () => {
  const owned = [];
  const [trunk] = prototype();
  assert.deepEqual(withCrownShadowCaster([trunk], owned), [trunk]);
  assert.equal(owned.length, 0);
});

test('the caster draws nothing in colour and a soft-rimmed shape in the shadow pass', () => {
  const owned = [];
  const mesh = build(withCrownShadowCaster(prototype(), owned))[2];
  const { material } = mesh;
  assert.equal(material.userData.sharedInstanceMaterial, true);
  buildShader(mesh);

  const renderer = shaderTestRenderer();
  const { colorNode, positionNode } = renderer._getShadowNodes(material);
  assert.equal(positionNode, material.castShadowPositionNode, 'the shadow pass takes the real shape');
  const shadow = new THREE.NodeMaterial();
  shadow.isShadowPassMaterial = true;
  shadow.fog = false;
  shadow.colorNode = colorNode ?? vec4(0, 0, 0, 1);
  shadow.positionNode = positionNode;
  const drawn = Object.assign(Object.create(mesh), { material: shadow });
  const { fragmentShader } = buildShader(drawn, renderer);
  assert.match(fragmentShader, /\bdiscard\b/, 'the rim thins out by discarding');
  for (const resource of owned) resource.dispose();
});
