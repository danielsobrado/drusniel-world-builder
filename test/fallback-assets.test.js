import assert from 'node:assert/strict';
import test from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import {
  PrimitiveBuilder,
  addGrassBlade,
  addLeaf,
  buildBirdGlb,
  buildStaticGlb,
} from '../scripts/lib/fallback-mesh-builder.mjs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

test('fallback flora builder produces deterministic, grounded, non-degenerate GLB with expected materials', async () => {
  const make = () => {
    const grass = new PrimitiveBuilder({ name: 'GrassGrass_MAT', baseColor: [0.4, 0.6, 0.3, 1], roughness: 0.85 });
    addGrassBlade(grass, { baseX: 0, baseZ: 0, yaw: 0.5, lean: 0.25, height: 0.54, width: 0.036, segments: 4 });
    addLeaf(grass, { bx: 0.05, by: 0.01, bz: -0.02, yaw: 1.2, pitch: 0.4, length: 0.12, width: 0.04 });
    return buildStaticGlb({ nodeName: 'clump-01', primitives: [grass] });
  };
  const first = await make();
  const second = await make();
  assert.deepEqual(first, second, 'builder output must be deterministic');

  const doc = await io.readBinary(first);
  const root = doc.getRoot();
  const bounds = getBounds(root.getDefaultScene());
  assert.ok(bounds.min[1] >= -1e-6, `expected grounded min.y >= 0, got ${bounds.min[1]}`);
  assert.ok(bounds.max[1] > 0.4, `expected blade height > 0.4, got ${bounds.max[1]}`);
  assert.deepEqual(root.listMaterials().map(m => m.getName()), ['GrassGrass_MAT']);
  assert.equal(root.listNodes()[0].getName(), 'clump-01');
  const prim = root.listMeshes()[0].listPrimitives()[0];
  assert.ok(prim.getIndices().getCount() >= 21, 'expected blades + leaf triangles');
});

test('fallback bird builder produces rigged skinned bird with exact animation clip', async () => {
  const bytes = await buildBirdGlb({
    species: 'crow',
    clipName: 'SKM_Crow|SKM_Crow|Crow_Fly',
    duration: 2.5,
    wingSpan: 3.2,
    bodyLength: 1.55,
    bodyColor: [0.06, 0.07, 0.09, 1],
    wingColor: [0.05, 0.06, 0.08, 1],
    beakColor: [0.12, 0.12, 0.13, 1],
  });
  const doc = await io.readBinary(bytes);
  const root = doc.getRoot();
  assert.equal(root.getAsset().extras.runtimeSpecies, 'crow');
  assert.equal(root.getAsset().extras.runtimeClip, 'SKM_Crow|SKM_Crow|Crow_Fly');
  assert.equal(root.listSkins().length, 1);
  assert.equal(root.listSkins()[0].listJoints().length, 7);
  assert.deepEqual(root.listAnimations().map(a => a.getName()), ['SKM_Crow|SKM_Crow|Crow_Fly']);
  for (const prim of root.listMeshes()[0].listPrimitives()) {
    const weights = prim.getAttribute('WEIGHTS_0').getArray();
    for (let i = 0; i < weights.length; i += 4) {
      const sum = weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3];
      assert.ok(Math.abs(sum - 1) < 1e-5, `skin weights must sum to 1, got ${sum}`);
    }
  }
});
