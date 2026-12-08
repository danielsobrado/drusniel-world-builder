import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { applyStoneGrain, sharedStoneGrainTexture } from '../src/editor/construction/render/ConstructionStoneGrain.js';
import { stoneSurfaceProfile } from '../src/editor/workshop/ProceduralWorkshopStoneSurfaceConfig.js';

const options = { albedo: 0.5, roughness: 0.5, bump: 0.02, uvDensity: 0.58 };

test('no texture (tests, workers) leaves the stone material untouched', () => {
  assert.equal(sharedStoneGrainTexture(), null);
  const material = new THREE.MeshStandardNodeMaterial();
  applyStoneGrain(material, null, options);
  assert.equal(material.colorNode, null);
  assert.equal(material.roughnessNode, null);
  assert.equal(material.normalNode, null);
});

test('grain layers brightness, roughness and a bump over the existing normal', () => {
  const material = new THREE.MeshStandardNodeMaterial();
  applyStoneGrain(material, new THREE.Texture(), options);
  assert.ok(material.colorNode);
  assert.ok(material.roughnessNode);
  assert.ok(material.normalNode);
});

test('zero bump keeps the material normal', () => {
  const material = new THREE.MeshStandardNodeMaterial();
  applyStoneGrain(material, new THREE.Texture(), { ...options, bump: 0 });
  assert.equal(material.normalNode, null);
});

test('every palette carries grain settings, soft limestone calmer than default', () => {
  const soft = stoneSurfaceProfile('soft-limestone').material;
  const granite = stoneSurfaceProfile('granite').material;
  assert.ok(granite.grainAlbedo > soft.grainAlbedo);
  assert.ok(soft.grainBump > 0);
});
