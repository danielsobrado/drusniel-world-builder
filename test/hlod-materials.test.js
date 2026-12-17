import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, BufferAttribute, Mesh, PerspectiveCamera, Scene, WebGPURenderer } from 'three/webgpu';
import { regionalMaterial } from '../src/editor/stylized/hlod/RegionalBatch.js';
import { bakeProxyVertices, proxyMaterial } from '../src/editor/stylized/hlod/BakedProxyMaterial.js';

for (const family of ['architecture', 'landscape', 'regional']) {
  const architecture = family === 'architecture';
  test(`proxy bake preserves cached inputs and emits WGSL for ${family}`, () => {
    const geometry = new BoxGeometry();
    const source = new Float32Array(geometry.attributes.position.count * 3).fill(0.5);
    geometry.setAttribute('color', new BufferAttribute(source, 3));
    const steps = [...bakeProxyVertices(geometry, architecture)];
    assert.ok(steps.length > 0);
    assert.ok(source.every(x => x === 0.5));
    assert.ok(geometry.attributes.color.array.every(Number.isFinite));
    assert.ok(geometry.attributes.uv.array.every(Number.isFinite));
    const material = family === 'regional'
      ? regionalMaterial({ outerMeters: 12000, horizonFadeMeters: 1000 }) : proxyMaterial(architecture);
    const renderer = new WebGPURenderer({ canvas: { width: 1, height: 1, style: {}, addEventListener() {} } });
    // CPU shader generation without initializing a GPU device.
    renderer.hasFeature = () => false;
    renderer._bindings = undefined;
    const builder = renderer.backend.createNodeBuilder(new Mesh(geometry, material), renderer);
    builder.camera = new PerspectiveCamera();
    builder.scene = new Scene();
    builder.lightsNode = renderer.lighting.createNode([]);
    builder.build();
    assert.match(builder.vertexShader, /@vertex/);
    assert.match(builder.fragmentShader, /@fragment/);
    assert.equal(builder.fragmentShader.includes('textureSample'), architecture);
    assert.doesNotMatch(builder.fragmentShader, /mx_noise/);
    geometry.dispose();
    material.dispose();
  });
}
