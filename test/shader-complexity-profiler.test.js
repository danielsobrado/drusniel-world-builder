import test from 'node:test';
import assert from 'node:assert/strict';

import {
  analyzeWgslSource,
  createShaderComplexityProfiler,
  fnv1a32,
} from '../src/render/diagnostics/ShaderComplexityProfiler.js';

test('analyzeWgslSource counts bytes, functions, texture samples, vars, and stable hash', () => {
  const wgsl = `
    fn helper(x: f32) -> f32 {
      let y = x * 2.0;
      return y;
    }
    @fragment fn main() -> @location(0) vec4<f32> {
      var a = textureSample(t0, s0, vec2<f32>(0.5, 0.5));
      let b = textureLoad(t1, vec2<i32>(0, 0), 0);
      return a + b * helper(1.0);
    }
  `;
  const metrics = analyzeWgslSource(wgsl);
  assert.equal(metrics.bytes, wgsl.length);
  assert.equal(metrics.fnCount, 2);
  assert.equal(metrics.textureSampleCount, 2);
  assert.equal(metrics.varCount, 3);
  assert.equal(metrics.sourceHash, fnv1a32(wgsl));
});

test('createShaderComplexityProfiler tracks duplicate shaders, duplicate pipelines, and async timings', async () => {
  let clock = 100;
  const profiler = createShaderComplexityProfiler({ now: () => clock });
  const fakeDevice = {
    createShaderModule({ code }) {
      clock += 2;
      return { code };
    },
    createRenderPipeline(descriptor) {
      clock += 5;
      return { descriptor };
    },
    createRenderPipelineAsync(descriptor) {
      clock += 1;
      return new Promise((resolve) => {
        clock += 20;
        resolve({ descriptor });
      });
    },
    createComputePipeline(descriptor) {
      clock += 3;
      return { descriptor };
    },
    createComputePipelineAsync(descriptor) {
      clock += 1;
      return Promise.resolve({ descriptor });
    },
  };

  assert.equal(profiler.attach(fakeDevice), true);

  const vert = fakeDevice.createShaderModule({ label: 'terrain-vert', code: 'fn vs() {}' });
  const frag1 = fakeDevice.createShaderModule({ label: 'terrain-frag', code: 'fn fs() { var x = textureSample(t, s, uv); }' });
  const frag2 = fakeDevice.createShaderModule({ label: 'terrain-frag-dup', code: 'fn fs() { var x = textureSample(t, s, uv); }' });

  const desc = {
    label: 'terrain-main',
    vertex: { module: vert, entryPoint: 'vs' },
    fragment: { module: frag1, entryPoint: 'fs', targets: [{ format: 'rgba16float' }] },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
  };
  fakeDevice.createRenderPipeline(desc);
  await fakeDevice.createRenderPipelineAsync({
    ...desc,
    fragment: { module: frag2, entryPoint: 'fs', targets: [{ format: 'rgba16float' }] },
  });

  const report = profiler.getReport();
  assert.equal(report.shaderModules, 3);
  assert.equal(report.uniqueShaderModules, 2);
  assert.equal(report.duplicateShaderModules, 1);
  assert.equal(report.pipelines, 2);
  assert.equal(report.uniquePipelines, 1);
  assert.equal(report.duplicatePipelines, 1);
  assert.equal(report.pipelinesByKind['render-sync'], 1);
  assert.equal(report.pipelinesByKind['render-async'], 1);
  assert.equal(report.largestShaders[0].label, 'terrain-frag');
  assert.ok(profiler.getSource(report.largestShaders[0].sourceHash).includes('textureSample'));

  profiler.detach();
  assert.equal(Object.hasOwn(fakeDevice, 'createShaderModule'), false);
});
