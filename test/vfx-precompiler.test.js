import test from 'node:test';
import assert from 'node:assert/strict';
import { createVfxPrecompiler } from '../src/editor/vfx/render/VfxPrecompiler.js';

function fixture({ failCleanup = false } = {}) {
  const events = [];
  const meshes = [{ visible: false, geometry: { instanceCount: 0 } }, { visible: true }];
  let resolve, reject;
  const gate = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  const backend = { device: {} };
  const renderer = { backend, compileAsync(scene, camera) {
    events.push(['compile', scene.children.length, camera]);
    return gate;
  } };
  const camera = {};
  const precompiler = createVfxPrecompiler({
    meshes,
    createScene: () => ({
      children: [],
      add(proxy) { this.children.push(proxy); },
      remove(proxy) { this.children.splice(this.children.indexOf(proxy), 1); },
    }),
    createProxy(mesh) {
      return { geometry: { dispose() { events.push('geometry'); } },
        dispatchEvent(event) { events.push(event.type); if (failCleanup) throw Error('dispose listener'); }, source: mesh };
    },
    warn() { events.push('warn'); },
  });
  return { events, meshes, renderer, camera, precompiler, resolve, reject };
}

test('overlapping VFX requests share one compilation without touching live state', async () => {
  const f = fixture();
  const promise = f.precompiler.compile(f.renderer, f.camera);
  assert.equal(f.precompiler.compile(f.renderer, f.camera), promise);
  assert.equal(await f.precompiler.compile(f.renderer, {}), false);
  assert.equal(f.events.filter(e => Array.isArray(e)).length, 1);
  f.meshes[0].visible = true;
  f.meshes[0].geometry.instanceCount = 42;
  f.meshes[1].visible = false;
  f.resolve();
  assert.equal(await promise, true);
  assert.equal(f.meshes[0].visible, true);
  assert.equal(f.meshes[0].geometry.instanceCount, 42);
  assert.equal(f.meshes[1].visible, false);
  assert.deepEqual(f.events.slice(1), ['dispose', 'geometry', 'dispose', 'geometry']);
});

test('closing during compilation waits for proxies before retiring shared resources', async () => {
  const f = fixture();
  const pending = f.precompiler.compile(f.renderer, f.camera);
  await Promise.resolve();
  f.precompiler.close(() => f.events.push('retire'));
  f.precompiler.close(() => f.events.push('duplicate'));
  assert.equal(f.events.includes('retire'), false);
  assert.equal(await f.precompiler.compile(f.renderer, f.camera), false);
  f.resolve();
  assert.equal(await pending, false);
  assert.deepEqual(f.events.slice(1), ['dispose', 'geometry', 'dispose', 'geometry', 'retire']);
});

test('failure cleans up and a device replacement cannot report success', async () => {
  const f = fixture();
  const pending = f.precompiler.compile(f.renderer, f.camera);
  await Promise.resolve();
  f.reject(new Error('compile'));
  assert.equal(await pending, false);
  assert.deepEqual(f.events.slice(1), ['warn', 'dispose', 'geometry', 'dispose', 'geometry']);
  const other = fixture();
  const work = other.precompiler.compile(other.renderer, other.camera);
  await Promise.resolve();
  other.renderer.backend.device = {};
  other.resolve();
  assert.equal(await work, false);
});

test('close before scheduled compilation performs no GPU work', async () => {
  const f = fixture();
  const pending = f.precompiler.compile(f.renderer, f.camera);
  f.precompiler.close(() => f.events.push('retire'));
  assert.equal(await pending, false);
  assert.deepEqual(f.events, ['retire']);
});

test('device replacement before the scheduled work never starts compilation', async () => {
  const f = fixture();
  const pending = f.precompiler.compile(f.renderer, f.camera);
  f.renderer.backend.device = {};
  assert.equal(await pending, false);
  assert.deepEqual(f.events, []);
});

test('a failed proxy disposal listener does not leak other geometries or block retirement', async () => {
  const f = fixture({ failCleanup: true });
  const pending = f.precompiler.compile(f.renderer, f.camera);
  await Promise.resolve();
  f.precompiler.close(() => f.events.push('retire'));
  f.resolve();
  assert.equal(await pending, false);
  assert.deepEqual(f.events.slice(1), ['dispose', 'warn', 'geometry', 'dispose', 'warn', 'geometry', 'retire']);
});
