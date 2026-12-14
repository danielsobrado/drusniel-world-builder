import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createVfxSystem } from '../src/editor/vfx/VfxSystem.js';

test('VFX compilation owns private geometry and defers live material disposal', async () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const effects = createVfxSystem({ scene, groundHeight: () => 0, capacity: 8 });
  const live = [effects.internals.renderer.mesh, effects.internals.decals.mesh, effects.internals.blobs.mesh];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let proxies;
  let geometryDisposals = 0;
  let materialDisposals = 0;
  for (const mesh of live) mesh.material.addEventListener('dispose', () => materialDisposals++);
  const renderer = {
    compileAsync(compileScene, compileCamera) {
      assert.equal(compileCamera, camera);
      proxies = [...compileScene.children];
      for (let i = 0; i < live.length; i++) {
        assert.notEqual(proxies[i].geometry, live[i].geometry);
        assert.equal(proxies[i].material, live[i].material);
        assert.notEqual(proxies[i].geometry.attributes.position.array, live[i].geometry.attributes.position.array);
        proxies[i].geometry.addEventListener('dispose', () => geometryDisposals++);
      }
      assert.equal(proxies[0].geometry.instanceCount, 1);
      assert.notEqual(proxies[0].geometry.attributes.vfxA.array, live[0].geometry.attributes.vfxA.array);
      return gate;
    },
  };
  const pending = effects.precompile(renderer, camera);
  try {
    await Promise.resolve();
    assert.equal(proxies?.length, 3);
    assert.equal(live[0].geometry.instanceCount, 0);
    assert.ok(live.every(mesh => !mesh.visible));
    live[0].geometry.instanceCount = 3;
    live[0].visible = true;
    effects.dispose();
    assert.equal(scene.children.length, 0);
    assert.equal(materialDisposals, 0);
    release();
    assert.equal(await pending, false);
    assert.equal(geometryDisposals, 3);
    assert.equal(materialDisposals, 3);
    assert.equal(live[0].geometry.instanceCount, 3);
    assert.equal(live[0].visible, true);
  } finally {
    release();
    await pending;
    effects.dispose();
  }
});
