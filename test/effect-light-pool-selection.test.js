import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createEffectLightPool } from '../src/editor/vfx/render/EffectLightPool.js';
import { spellWorldLight } from '../src/editor/vfx/render/SpellWorldLight.js';

function fixture(sceneLights) {
  const scene = new THREE.Scene();
  const lighting = {
    lightPositionValues: Array.from({ length: 4 }, () => new THREE.Vector4()),
    lightColorValues: Array.from({ length: 4 }, () => new THREE.Vector4()),
  };
  const pool = createEffectLightPool({ scene, lighting, sceneLights });
  return { scene, pool, lighting };
}

function add(pool, x, intensity, hold = 10) {
  pool.acquire({ position: { x, y: 1, z: 2 }, intensity, range: 7, attack: 0, hold, decay: 100 });
}

test('world light selects the first brightest slot without real lights', () => {
  const { pool, scene } = fixture(0);
  try {
    add(pool, 1, 20); add(pool, 2, 60); add(pool, 3, 60);
    pool.update(0.1, 0.1);
    assert.equal(scene.children.length, 0);
    assert.equal(spellWorldLight.position.value.x, 2);
    assert.equal(spellWorldLight.position.value.w, 7);
  } finally { pool.dispose(); }
});

test('one and multiple real lights preserve intensity order and ties', () => {
  for (const count of [1, 3]) {
    const { pool, scene } = fixture(count);
    try {
      add(pool, 1, 20); add(pool, 2, 60); add(pool, 3, 60);
      pool.update(0.1, 0.1);
      assert.deepEqual(scene.children.map(light => light.position.x), [2, 3, 1].slice(0, count));
      assert.deepEqual(scene.children.map(light => light.intensity), [60, 60, 20].slice(0, count));
      assert.equal(spellWorldLight.position.value.x, 2);
    } finally { pool.dispose(); }
  }
});

test('expired brightest light hands off to the remaining light and clears on expiry', () => {
  const { pool, scene } = fixture(1);
  try {
    add(pool, 1, 100, 0.1); add(pool, 2, 20, 1);
    pool.update(0.05, 0.05);
    assert.equal(spellWorldLight.position.value.x, 1);
    pool.update(0.2, 0.25);
    assert.equal(spellWorldLight.position.value.x, 2);
    pool.update(2, 2.25);
    assert.equal(spellWorldLight.position.value.w, 0);
    assert.equal(scene.children[0].intensity, 0);
  } finally { pool.dispose(); }
});
