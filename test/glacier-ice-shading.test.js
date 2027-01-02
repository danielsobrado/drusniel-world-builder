import test from 'node:test';
import assert from 'node:assert/strict';
import { float } from 'three/tsl';
import { glacierIceBody } from '../src/editor/stylized/GlacierIceShading.js';
import { FAR_GLACIER_ICE } from '../src/editor/materials/TerrainMaterialBakeFarColor.js';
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
