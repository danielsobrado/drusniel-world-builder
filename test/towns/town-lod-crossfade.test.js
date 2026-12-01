import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';

import { TOWN_LOD_FAR, TOWN_LOD_NEAR, TOWN_LOD_SPLIT } from '../../src/editor/towns/TownLod.js';
import { TownMesh } from '../../src/editor/towns/TownMesh.js';
import { PerfCounters } from '../../src/editor/performance/qa/PerfCounters.js';

function makeKitMaterial(tier) {
  const mat = new THREE.MeshBasicMaterial();
  mat.userData.townKit = {
    lodFade: { value: new THREE.Vector4(1, 0, tier === 'far' ? -1 : 1, 0.35) },
    lodFocus: { value: new THREE.Vector4(0, 0, 118, 142) },
    tier,
  };
  return mat;
}

function makeTownMesh(count = 40) {
  const nearGeo = new THREE.BoxGeometry(2, 2, 2, 2, 2, 2); // more triangles
  const farGeo = new THREE.BoxGeometry(2, 2, 2, 1, 1, 1);  // <= 80% of near
  const assets = {
    modules: new Map([['Wall', { opaque: nearGeo, glass: [] }]]),
    farModules: new Map([['Wall', { opaque: farGeo, glass: [] }]]),
    isInterior: () => false,
  };
  const palette = {
    createKitMaterial: (_look, tier) => makeKitMaterial(tier),
    kitMaterial: () => makeKitMaterial('near'),
    glassMaterial: () => new THREE.MeshBasicMaterial(),
  };
  const values = new Float32Array(Array.from({ length: count }, (_, i) => [i * 10, 0, 0, 0]).flat());
  const layout = {
    settlementId: 1,
    name: 'Testburg',
    anchor: { x: 0, z: 0 },
    parts: new Map([['Wall', values]]),
    doors: [],
  };
  return new TownMesh({ assets, palette, layout });
}

test('whole-town LOD swap cross-fades on the GPU clock and draws both kits only during the fade', () => {
  PerfCounters.reset();
  const mesh = makeTownMesh(10);
  const mod = mesh.modules[0];
  assert.equal(mod.nearMeshes[0].visible, true);
  assert.equal(mod.farMeshes[0].visible, false);

  mesh.beginLodTransition(TOWN_LOD_FAR, 1000, 0.35);
  assert.equal(PerfCounters.get('townLodSwitches'), 1);
  assert.equal(PerfCounters.get('townFadeSnaps'), 0);
  // Both kits are visible while fading, with timed-fade values encoded (>= 2).
  assert.equal(mod.nearMeshes[0].visible, true);
  assert.equal(mod.farMeshes[0].visible, true);
  assert.ok(mesh.nearKit.userData.townKit.lodFade.value.x >= 2);
  assert.ok(mesh.farKit.userData.townKit.lodFade.value.x >= 2);

  // Mid-fade: still transitioning, both visible.
  assert.equal(mesh.advanceLodTransition(1150), false);
  assert.equal(mod.nearMeshes[0].visible, true);
  assert.equal(mod.farMeshes[0].visible, true);

  // After 0.35 s: near kit hides, far kit settles to static 1.
  assert.equal(mesh.advanceLodTransition(1400), true);
  assert.equal(mesh.lod, TOWN_LOD_FAR);
  assert.equal(mod.nearMeshes[0].visible, false);
  assert.equal(mod.farMeshes[0].visible, true);
  assert.equal(mesh.farKit.userData.townKit.lodFade.value.x, 1);
  mesh.dispose();
});

test('reversing a whole-town fade mid-flight completes on the reversed target', () => {
  const mesh = makeTownMesh(8);
  const mod = mesh.modules[0];
  mesh.beginLodTransition(TOWN_LOD_FAR, 1000, 0.35);
  // Reverse back to NEAR halfway through.
  mesh.beginLodTransition(TOWN_LOD_NEAR, 1175, 0.35);
  assert.equal(mod.nearMeshes[0].visible, true);
  assert.equal(mod.farMeshes[0].visible, true);
  assert.equal(mesh.advanceLodTransition(1250), false);
  assert.equal(mesh.advanceLodTransition(1600), true);
  assert.equal(mesh.lod, TOWN_LOD_NEAR);
  assert.equal(mod.nearMeshes[0].visible, true);
  assert.equal(mod.farMeshes[0].visible, false);
  mesh.dispose();
});

test('split town with fadeBand overlaps transition-ring placements in both kits and survives teleports', () => {
  const mesh = makeTownMesh(50);
  const mod = mesh.modules[0];
  mesh.split(0, 0, 100, 12);
  assert.equal(mesh.lod, TOWN_LOD_SPLIT);
  assert.equal(mesh.nearKit.userData.townKit.lodFade.value.y, 1);
  assert.equal(mesh.farKit.userData.townKit.lodFade.value.y, 1);
  assert.deepEqual(mesh.nearKit.userData.townKit.lodFocus.value.toArray(), [0, 0, 88, 112]);

  const drawnX = (m) => Array.from({ length: m.count }, (_, k) => m.instanceMatrix.array[k * 16 + 12]);
  const nearX = new Set(drawnX(mod.nearMeshes[0]));
  const farX = new Set(drawnX(mod.farMeshes[0]));
  // Placements inside the GPU fade band [88, 112] must be present in BOTH near and far kits.
  for (const x of [90, 100, 110]) {
    assert.ok(nearX.has(x), `x=${x} should be in near kit during fade band`);
    assert.ok(farX.has(x), `x=${x} should be in far kit during fade band`);
  }
  // Teleporting to x=490 restores x=0 into the far kit.
  mesh.split(490, 0, 100, 12);
  const farAfter = new Set(drawnX(mod.farMeshes[0]));
  assert.ok(farAfter.has(0), 'previously excluded placement at x=0 must return to far kit after teleport');
  mesh.dispose();
});

test('modules without a far tier keep the static kit material and never fade out in split cities', () => {
  const nearGeo = new THREE.BoxGeometry(2, 2, 2, 2, 2, 2);
  const farGeo = new THREE.BoxGeometry(2, 2, 2, 1, 1, 1);
  const assets = {
    modules: new Map([
      ['Wall', { opaque: nearGeo, glass: [] }],
      ['Chimney', { opaque: farGeo, glass: [] }], // no far module -> must stay static
    ]),
    farModules: new Map([['Wall', { opaque: farGeo, glass: [] }]]),
    isInterior: () => false,
  };
  const staticKit = makeKitMaterial('near');
  const palette = {
    createKitMaterial: (_look, tier) => makeKitMaterial(tier),
    kitMaterial: () => staticKit,
    glassMaterial: () => new THREE.MeshBasicMaterial(),
  };
  const values = new Float32Array([0, 0, 0, 0, 200, 0, 0, 0]);
  const layout = {
    settlementId: 2,
    name: 'Splitburg',
    anchor: { x: 0, z: 0 },
    parts: new Map([['Wall', values], ['Chimney', values]]),
    doors: [],
  };
  const mesh = new TownMesh({ assets, palette, layout });
  mesh.split(0, 0, 100, 12);
  const wall = mesh.modules.find((m) => m.nearMeshes[0].name.startsWith('Wall:'));
  const chimney = mesh.modules.find((m) => m.nearMeshes[0].name.startsWith('Chimney:'));
  assert.equal(wall.nearMeshes[0].material, mesh.nearKit);
  assert.equal(wall.nearMeshes[0].material.userData.townKit.lodFade.value.y, 1);
  assert.equal(chimney.nearMeshes[0].material, staticKit);
  assert.equal(chimney.nearMeshes[0].material.userData.townKit.lodFade.value.y, 0, 'farless module must stay static');
  assert.equal(chimney.nearMeshes[0].material.userData.townKit.lodFade.value.x, 1);
  mesh.dispose();
});
