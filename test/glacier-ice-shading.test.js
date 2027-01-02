import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { float, vec3 } from 'three/tsl';
import { glacierIceBody } from '../src/editor/stylized/GlacierIceShading.js';
import { FAR_GLACIER_ICE } from '../src/editor/materials/TerrainMaterialBakeFarColor.js';
import { createGlacierSeracMaterial, seracIce } from '../src/editor/stylized/ice/GlacierSeracMaterial.js';
import { createGlacierSeracGeometry } from '../src/editor/stylized/ice/glacierSeracGeometry.js';
import { buildShader, shaderTestRenderer } from './helpers/buildShader.js';
import { evaluateShaderNode as evaluate } from './helpers/evaluateShaderNode.js';

const linear = (hex) => [1, 3, 5].map((at) => {
  const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const iceAt = (hummock, facing) => evaluate(glacierIceBody(float(hummock), float(facing)).color);
const saturation = (rgb) => 1 - Math.min(...rgb) / Math.max(...rgb);
const HUMMOCKS = Array.from({ length: 25 }, (_, i) => -0.6 + i * 0.05);

test('near glacier ice averages to the colour the far bake gives it', () => {
  for (const facing of [0.15, 0.4, 0.9]) {
    // Hummocks lie about zero, as the noise that makes them.
    const weights = HUMMOCKS.map((h) => Math.exp(-((h / 0.3) ** 2))), total = weights.reduce((a, b) => a + b);
    const mean = [0, 1, 2].map((c) => HUMMOCKS.reduce((sum, h, i) => sum + iceAt(h, facing)[c] * weights[i], 0) / total);
    linear(FAR_GLACIER_ICE).forEach((far, c) => assert.ok(Math.abs(mean[c] - far) < 0.12, `facing ${facing}: ${mean} against ${far}`));
  }
});

test('ice is weathered grey-white with blue in its hollows, and glaring nowhere', () => {
  for (const facing of [0.1, 0.5, 1]) {
    for (const hummock of HUMMOCKS) assert.ok(saturation(iceAt(hummock, facing)) < 0.55, `${hummock}, ${facing}: ${iceAt(hummock, facing)}`);
    assert.ok(saturation(iceAt(-0.5, facing)) > saturation(iceAt(0.5, facing)) + 0.1, 'hollows are bluer');
  }
});

test('broken blocks of ice are the ground\'s ice: weathered, bluer where cut, no blue glass even against the sun', () => {
  const at = (hollow, facing, through) => evaluate(seracIce(float(hollow), float(facing), vec3(1), float(through)));
  for (const facing of [0.1, 0.5, 1]) {
    for (const through of [0, 1]) {
      for (const hollow of [0, 0.25, 0.5, 0.75, 1]) assert.ok(saturation(at(hollow, facing, through)) < 0.6, `${hollow}, ${facing}, ${through}`);
      assert.ok(saturation(at(0, facing, through)) < 0.3, 'weathered faces are nearly grey');
      assert.ok(saturation(at(1, facing, through)) > saturation(at(0, facing, through)) + 0.1, 'cut faces are bluer');
    }
  }
});

test('the block material generates for WebGPU and WebGL', () => {
  const geometry = createGlacierSeracGeometry(1);
  geometry.setAttribute('instanceSeed', new THREE.InstancedBufferAttribute(new Float32Array(1), 1));
  const material = createGlacierSeracMaterial({ sunDirection: new THREE.Vector3(0, 1, 0) });
  for (const forceWebGL of [false, true]) buildShader(new THREE.InstancedMesh(geometry, material, 1), shaderTestRenderer({ forceWebGL }));
});
