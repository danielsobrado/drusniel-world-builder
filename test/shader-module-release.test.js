import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installShaderModuleRelease } from '../src/render/ShaderModuleRelease.js';

function setup() {
  let time = 0, due = null;
  const made = [], data = new WeakMap();
  const backend = { isWebGPUBackend: true, createProgram() { throw new Error('three must not make the module itself'); },
    device: { createShaderModule(descriptor) { const module = { ...descriptor }; made.push(module); return module; } },
    get(key) { if (!data.has(key)) data.set(key, {}); return data.get(key); } };
  const release = installShaderModuleRelease({ backend }, { idleMs: 100, now: () => time,
    schedule: (run, ms) => { due = { run, at: time + ms }; return due; }, cancel: () => { due = null; } });
  return { backend, made, release, pending: () => due, pass(ms) {
    time += ms;
    if (due && due.at <= time) { const { run } = due; due = null; run(); }
  } };
}
// As WebGPUPipelineUtils does.
const pipelineFrom = (backend, program) => Object.assign({}, backend.get(program).module, { targets: [] });

test('pipelines made close together share one module, which is let go once idle and made again when needed', () => {
  const { backend, made, release, pass, pending } = setup();
  const program = { stage: 'fragment', name: 'stone', code: 'fn main() {}' };
  backend.createProgram(program);
  const first = pipelineFrom(backend, program);
  assert.equal(first.module, made[0]);
  assert.equal(first.entryPoint, 'main');
  assert.deepEqual([made[0].label, made[0].code], ['fragment_stone', 'fn main() {}']);
  pass(60);
  assert.equal(pipelineFrom(backend, program).module, made[0]);
  pass(40);
  assert.equal(release.stats.held, 1, 'used again since: kept for another round');
  pass(100);
  assert.equal(release.stats.held, 0);
  assert.equal(pending(), null, 'nothing held, nothing scheduled');
  assert.equal(pipelineFrom(backend, program).module, made[1]);
  assert.equal(made[1].code, 'fn main() {}');
  assert.deepEqual([release.stats.created, release.stats.remade, release.stats.released], [1, 1, 1]);
});

test('disposal puts the backend back and stops the sweep', () => {
  const { backend, release, pending } = setup();
  const program = { stage: 'vertex', name: '', code: 'x' };
  backend.createProgram(program);
  pipelineFrom(backend, program);
  release.dispose();
  assert.equal(pending(), null);
  assert.throws(() => backend.createProgram(program), /itself/);
});

test('a WebGL renderer is left alone', () => {
  const backend = { createProgram() {} }, before = backend.createProgram;
  installShaderModuleRelease({ backend }).dispose();
  assert.equal(backend.createProgram, before);
});

test('three still reads a program stage the way the release relies on', () => {
  const utils = readFileSync('node_modules/three/src/renderers/webgpu/utils/WebGPUPipelineUtils.js', 'utf8');
  assert.match(utils, /Object\.assign\( \{\}, vertexModule, /);
  assert.match(utils, /Object\.assign\( \{\}, fragmentModule, /);
  assert.match(utils, /_computePipelineDescriptor\.compute = computeProgram;/);
  const backend = readFileSync('node_modules/three/src/renderers/webgpu/WebGPUBackend.js', 'utf8');
  assert.match(backend, /programGPU\.module = \{\s+module: this\.device\.createShaderModule/);
});
