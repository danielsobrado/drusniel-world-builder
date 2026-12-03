import assert from 'node:assert/strict';
import test from 'node:test';
import { DataTexture, Mesh, MeshBasicNodeMaterial, PlaneGeometry } from 'three/webgpu';
import { dFdx, dFdy, uv } from 'three/tsl';
import { repeatMipTextureLoad } from '../src/editor/stylized/RepeatMipTextureLoad.js';
import { buildShader, shaderTestRenderer } from './helpers/buildShader.js';

test('repeat mip loads compile on both WebGPU and WebGL', () => {
  const map = new DataTexture(new Uint8Array(4 * 4 * 4), 4, 4);
  const geometry = new PlaneGeometry();
  for (const forceWebGL of [false, true]) {
    const material = new MeshBasicNodeMaterial();
    const point = uv();
    material.colorNode = repeatMipTextureLoad(map, point, dFdx(point), dFdy(point)).rgb;
    const shader = buildShader(new Mesh(geometry, material), shaderTestRenderer({ forceWebGL }));
    assert.match(shader.fragmentShader, forceWebGL ? /\btexelFetch\(/ : /\btextureLoad\(/);
  }
});
