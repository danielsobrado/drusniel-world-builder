import assert from 'node:assert/strict';
import test from 'node:test';
import { MeshStandardMaterial } from 'three';
import { bool } from 'three/tsl';
import { cutBodyAtEye } from '../src/editor/character/firstPersonBody.js';

test('the player\'s body is cut around the eye by its own distance, and its shadow stays whole', () => {
  const plain = cutBodyAtEye(new MeshStandardMaterial());
  assert.ok(plain.maskNode?.isNode && plain.maskShadowNode?.isNode);
  assert.notEqual(plain.maskShadowNode, plain.maskNode, 'a cut shadow would lose its head');
  // The renderer copies a glTF material's own enumerable properties into its node material.
  assert.ok(Object.keys(plain).includes('maskNode') && Object.keys(plain).includes('maskShadowNode'));
  const holed = new MeshStandardMaterial();
  holed.maskNode = bool(true);
  const before = holed.maskNode;
  assert.notEqual(cutBodyAtEye(holed).maskNode, before, 'an existing mask is kept and narrowed');
});
