import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { load } from 'js-yaml';
import { MeshoptDecoder } from 'meshoptimizer';
import { createShippedTreeRegistry } from './helpers/shippedTreeRegistry.js';

const yaml = async file => load(await readFile(new URL(`../${file}`, import.meta.url), 'utf8'));
const settings = await yaml('config/grove-trees.yaml');
const { assets } = (await yaml('editor.config.yaml')).stylizedSurface;
const labs = await yaml('config/labs.yaml');
const rows = assets.treeVariants.filter(row => row.grown === 'groves');

test('one row draws every tree of the groves, in broadleaf country only', () => {
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.deepEqual(row.prototypeGroups.flat().sort(), settings.trees.map(({ name }) => name).sort());
  assert.deepEqual([row.trunkMaterial, row.leafMaterial], [settings.materials.bark, settings.materials.leaves]);
  assert.ok(row.species.every(species => species.startsWith('broadleaf')), 'conifers, palms, acacias and swamp giants keep their own');
  assert.ok(labs.groveBiomes.every(tile => row.tileIds.includes(tile)), 'a biome of the labs settings that the row leaves out grows none');
});

test('the groves keep to their share of the stands, and every other stand has trees of its own', () => {
  const { registry, sceneOf } = createShippedTreeRegistry({ assets });
  const [{ scene, standShare, species: [species] }] = rows;
  const grows = (tile, stand) => registry.prototypesFor(species, tile, 'mature', stand).map(sceneOf).includes(scene);
  for (const tile of labs.groveBiomes) {
    const stands = Array.from({ length: 2000 }, (_, i) => `patch:96:${i % 50}:${Math.floor(i / 50)}`);
    const share = stands.filter(stand => grows(tile, stand)).length / stands.length;
    assert.ok(Math.abs(share - standShare) < 0.04, `biome ${tile}: ${share} of the stands`);
    assert.ok(stands.every(stand => registry.prototypesFor(species, tile, 'mature', stand).length > 0));
    assert.ok(!grows(tile, null), 'a tree that stands in no wood is never one');
  }
});

test('the shipped trees keep to their triangles and stand on the ground', async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const document = await io.readBinary(await readFile(new URL(`../${settings.output}`, import.meta.url)));
  const roots = document.getRoot().listScenes()[0].listChildren();
  assert.deepEqual(roots.map(root => root.getName()).sort(), settings.trees.map(({ name }) => name).sort());
  for (const root of roots) {
    let triangles = 0, low = Infinity, high = -Infinity;
    root.traverse(node => node.getMesh()?.listPrimitives().forEach(primitive => {
      triangles += primitive.getIndices().getCount() / 3;
      low = Math.min(low, primitive.getAttribute('POSITION').getMin([])[1]);
      high = Math.max(high, primitive.getAttribute('POSITION').getMax([])[1]);
    }));
    assert.ok(triangles > 0 && triangles <= settings.maxTriangles, `${root.getName()}: ${triangles} triangles`);
    assert.ok(Math.abs(low) < 0.3 && high > 7, `${root.getName()} reaches from ${low.toFixed(2)} to ${high.toFixed(2)} m`);
  }
});
