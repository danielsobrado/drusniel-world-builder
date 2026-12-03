import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { GpuOcclusion } from '../src/render/occlusion/GpuOcclusion.js';
import { visibilityShader } from '../src/render/occlusion/occlusionShaders.js';
import { iceSparkle } from '../src/editor/locations/materials/ice/IceSparkle.js';
import { ggxSpecular } from '../src/editor/locations/materials/ice/IceBrdf.js';
import { shadeSurface } from '../src/editor/locations/materials/LocationShading.js';
import { float, vec3 } from 'three/tsl';
import { readFileSync } from 'node:fs';

test('GpuOcclusion.dispose dispatches dispose on retained occluder proxies', () => {
  const occlusion = new GpuOcclusion({ renderer: {}, scene: new THREE.Scene(), camera: null }, { enabled: false });
  const proxy = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  let disposed = false;
  proxy.addEventListener('dispose', () => { disposed = true; });
  occlusion.proxies.set({}, proxy);
  occlusion.scene.add(proxy);

  occlusion.dispose();
  assert.equal(disposed, true);
  assert.equal(occlusion.proxies.size, 0);
});

test('occlusion visibilityShader clamps mip coordinates to mipLimit before textureLoad', () => {
  assert.ok(visibilityShader.includes('textureDimensions(pyramid, i32(level))'));
  assert.ok(visibilityShader.includes('clamp(vec2i(floor(item.rect.xy / scale)), vec2i(0), mipLimit)'));
  assert.ok(visibilityShader.includes('clamp(vec2i(floor(item.rect.zw / scale)), vec2i(0), mipLimit)'));
});

test('IceSparkle uses ascending WGSL smoothstep edges and guards half-vector normalization', () => {
  const source = readFileSync(new URL('../src/editor/locations/materials/ice/IceSparkle.js', import.meta.url), 'utf8');
  assert.equal(source.includes('smoothstep(0.085, 0.012'), false);
  assert.ok(source.includes('smoothstep(0.012, 0.085, footprint).oneMinus()'));

  const packMap = new THREE.DataTexture(new Uint8Array(4 * 4 * 4), 4, 4);
  assert.ok(iceSparkle({
    point: vec3(1, 2, 3),
    normal: vec3(0, 1, 0),
    packMap,
    lightDir: vec3(0, 1, 0),
    near: float(1),
  }));
  assert.ok(ggxSpecular(vec3(0, 1, 0), vec3(0, 1, 0), float(0.2)));
  assert.ok(shadeSurface({
    albedo: vec3(0.5, 0.5, 0.5),
    normal: vec3(0, 1, 0),
    roughness: float(0.4),
  }));
});
