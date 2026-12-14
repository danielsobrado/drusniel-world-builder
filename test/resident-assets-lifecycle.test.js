import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ResidentAssets } from '../src/editor/actors/ResidentAssets.js';
import { NPC_LOD_RATIOS, npcStageKey } from '../src/editor/actors/scenePreprocessing.js';

test('resident asset retirement during stage resolution disposes the source once', async () => {
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  const scene = new THREE.Group();
  scene.add(new THREE.Mesh(geometry, material));
  let geometryDisposals = 0, materialDisposals = 0, loads = 0;
  geometry.addEventListener('dispose', () => geometryDisposals++);
  material.addEventListener('dispose', () => materialDisposals++);
  const assets = new ResidentAssets({ roster: { villager: { scene: 'test.glb' } },
    loader: { async loadAsync() { loads++; return { scene }; } } });
  assets.preprocessing = Promise.resolve({
    stagesFor(_source, _ordinal, source) {
      assets.dispose();
      return Object.fromEntries(NPC_LOD_RATIOS.slice(1).map(ratio => [
        npcStageKey(ratio), Uint32Array.from(source.index.array),
      ]));
    },
  });
  await assert.rejects(assets.load('villager'), /Residents disposed/);
  assert.equal(geometryDisposals, 1);
  assert.equal(materialDisposals, 1);
  await assert.rejects(assets.load('villager'), /Residents disposed/);
  assert.equal(loads, 1);
});

test('disposed residents do not start stage generation after preprocessing settles', async () => {
  const scene = new THREE.Group();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  let release, stages = 0;
  const assets = new ResidentAssets({ roster: { villager: { scene: 'test.glb' } },
    loader: { async loadAsync() { return { scene }; } } });
  assets.preprocessing = new Promise(resolve => { release = resolve; });
  const pending = assets.load('villager');
  await Promise.resolve();
  assets.dispose();
  release({ stagesFor() { stages++; throw Error('unexpected stage generation'); } });
  await assert.rejects(pending, /Residents disposed/);
  assert.equal(stages, 0);
});
