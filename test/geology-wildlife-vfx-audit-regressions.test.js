import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { AlpineRockView } from '../src/editor/stylized/alpine/AlpineRockView.js';
import { IcebergView } from '../src/editor/stylized/ice/IcebergView.js';
import { GlacierSeracView } from '../src/editor/stylized/ice/GlacierSeracView.js';
import { StylizedFlowerSlot } from '../src/editor/stylized/StylizedFlowerSlot.js';
import { SerpentSystem } from '../src/editor/wildlife/SerpentSystem.js';
import { createEffectDirector } from '../src/editor/vfx/effects/EffectDirector.js';
import { createGlacierSeracMaterial } from '../src/editor/stylized/ice/GlacierSeracMaterial.js';
import { createSerpentEyeMaterial } from '../src/editor/wildlife/serpentMaterial.js';
import { createVfxLightingUniforms, shadeVfx } from '../src/editor/vfx/render/VfxLightingUniforms.js';
import { vec3 } from 'three/tsl';
import { readFileSync } from 'node:fs';

test('AlpineRockView, IcebergView, GlacierSeracView, StylizedFlowerSlot, and SerpentSystem cancel drawPreparation on dispose', () => {
  const canceled = [];
  const drawPreparation = { cancel: (mesh) => canceled.push(mesh) };

  const rockMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 1);
  const capMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 1);
  const alpine = Object.create(AlpineRockView.prototype);
  alpine.terrainView = { drawPreparation };
  alpine.root = new THREE.Group();
  alpine.meshes = [rockMesh];
  alpine.snowCapMeshes = [capMesh];
  alpine.snowCapMaterial = new THREE.MeshBasicMaterial();
  let released = 0;
  alpine.releaseMined = () => { released += 1; };
  alpine.dispose();
  assert.equal(released, 1, 'it stops listening for mined rocks');
  assert.ok(canceled.includes(rockMesh));
  assert.ok(canceled.includes(capMesh));

  const bergMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 1);
  const berg = Object.create(IcebergView.prototype);
  berg.getDrawPreparation = () => drawPreparation;
  berg.root = new THREE.Group();
  berg.meshes = [bergMesh];
  berg.dispose();
  assert.ok(canceled.includes(bergMesh));

  const seracMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 1);
  const serac = Object.create(GlacierSeracView.prototype);
  serac.terrainView = { drawPreparation };
  serac.root = new THREE.Group();
  serac.meshes = [seracMesh];
  serac.dispose();
  assert.ok(canceled.includes(seracMesh));

  const flowerMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  const flower = Object.create(StylizedFlowerSlot.prototype);
  flower.terrainView = { drawPreparation, scene: new THREE.Scene() };
  flower.mesh = flowerMesh;
  flower.geometry = flowerMesh.geometry;
  flower.material = flowerMesh.material;
  flower.dispose();
  assert.ok(canceled.includes(flowerMesh));

  const serpentMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  const serpentRoot = new THREE.Group();
  serpentRoot.add(serpentMesh);
  const serpents = Object.create(SerpentSystem.prototype);
  serpents.terrainView = { drawPreparation };
  serpents.entries = new Map([['s1', {
    serpent: { root: serpentRoot, dispose: () => {} },
    skin: { release: () => {} },
  }]]);
  serpents.remove('s1', serpents.entries.get('s1'));
  assert.ok(canceled.includes(serpentMesh));
});

test('EffectDirector.shiftOrigin shifts subsequent bursts, follow lights, decals, press/mark, groundHeight, and spawned sub-effects', () => {
  const emitted = [];
  const lightSpecs = [];
  const decals = [];
  const presses = [];
  const marks = [];
  const spawned = [];
  const heightsQueried = [];

  const director = createEffectDirector({
    types: ['spark'],
    simulator: {
      random: { next: () => 0.5, range: (a) => a, signed: () => 0 },
      emit: (_typeIndex, params) => emitted.push({ x: params.x, y: params.y, z: params.z, anchorX: params.anchorX, anchorZ: params.anchorZ }),
    },
    lights: { acquire: (spec) => { lightSpecs.push(spec); return spec; } },
    decals: { spawn: (spec) => decals.push(spec) },
    shake: { add: () => {} },
    getListener: () => ({ x: 0, y: 0, z: 0 }),
    pressGround: (x, z) => presses.push({ x, z }),
    markGround: (x, z) => marks.push({ x, z }),
    groundHeight: (x, z) => { heightsQueried.push({ x, z }); return 0; },
    play: (id, ctx) => spawned.push({ id, ctx }),
  });

  const orbPos = { x: 100, y: 5, z: 200 };
  director.play((fx) => {
    fx.light({ position: { x: 100, y: 5, z: 200 }, follow: () => orbPos });
    fx.at(0.5, () => {
      fx.burst('spark', 1, { kind: 'point', center: { x: 100, y: 5, z: 200 } }, { anchor: { x: 100, y: 5, z: 200 } });
      fx.decal({ x: 100, z: 200 });
      fx.groundHeight(100, 200);
    });
    fx.press(0.4, 0.7, () => ({ x: 100, z: 200, radius: 2, strength: 1 }));
    fx.mark(0.4, 0.7, 'scorch', () => ({ x: 100, z: 200, radius: 2, strength: 1 }));
    fx.spawn('impact', { origin: { x: 100, y: 0, z: 200 } }, 0.5);
  }, {});

  // Floating-origin snaps by (+64, -32) before t = 0.5s.
  director.shiftOrigin(64, -32);
  director.update(0.55);

  assert.deepEqual(lightSpecs[0].follow(), { x: 36, y: 5, z: 232 });
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].x, 36);
  assert.equal(emitted[0].z, 232);
  assert.equal(emitted[0].anchorX, 36);
  assert.equal(emitted[0].anchorZ, 232);
  assert.equal(decals[0].x, 36);
  assert.equal(decals[0].z, 232);
  assert.deepEqual(presses[0], { x: 36, z: 232 });
  assert.deepEqual(marks[0], { x: 36, z: 232 });
  assert.deepEqual(heightsQueried[0], { x: 36, z: 232 });
  assert.deepEqual(spawned[0].ctx.origin, { x: 36, y: 0, z: 232 });
});

test('GiantSerpent.#inView passes camera.reversedDepth to Frustum.setFromProjectionMatrix', () => {
  const source = readFileSync(new URL('../src/editor/wildlife/GiantSerpent.js', import.meta.url), 'utf8');
  assert.ok(source.includes('this.frustum.setFromProjectionMatrix(this.projection, camera.coordinateSystem, camera.reversedDepth)'));
});

test('GlacierSeracMaterial, serpent eye material, and VfxLightingUniforms construct with NaN guards', () => {
  assert.ok(createGlacierSeracMaterial());
  assert.ok(createSerpentEyeMaterial());
  const uniforms = createVfxLightingUniforms();
  assert.ok(shadeVfx(uniforms, vec3(0, 0, 0), vec3(0, 1, 0)));
});
