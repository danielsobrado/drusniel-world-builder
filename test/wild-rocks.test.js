import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { load } from 'js-yaml';
import { stoneLabDocument } from '../scripts/lib/stone-lab-rocks.mjs';
import { placeRockSet } from '../src/config/RockSets.js';
import { createBiomePrototypeSelector } from '../src/editor/stylized/BiomePrototypeSelector.js';
import { requiredVariantKeys } from '../src/editor/stylized/StylizedVariantResidency.js';
import { geologicalRockFamily } from '../src/editor/stylized/rockGeologicalFamilies.js';

const yaml = async file => load(await readFile(new URL(`../${file}`, import.meta.url), 'utf8'));
const { output, kinds, ...settings } = await yaml('config/stone-lab-rocks.yaml');
const { stylizedSurface } = await yaml('editor.config.yaml');
const BIOMES = [...Array(13).keys(), 14, 15, 32];

const surfaceOf = set => {
  const surface = structuredClone(stylizedSurface);
  placeRockSet(surface, set);
  return surface;
};
const standing = ({ assets }) => assets.rockVariants.filter(row => !row.tileIds || row.tileIds.length > 0);
const selectorOf = rows => createBiomePrototypeSelector({ rules: rows.map(row => ({ ...row, communityKey: row.id })) });

test('every kind of rock is drawn by one row that names each of its rocks, near and far', () => {
  const rows = stylizedSurface.assets.rockVariants.filter(row => row.set === 'lab');
  assert.deepEqual(rows.map(row => row.scene).sort(), Object.keys(kinds).map(kind => `/${output.replace('assets/runtime-sources', 'assets')}/${kind}.glb`).sort());
  for (const row of rows) {
    const names = kinds[row.scene.match(/(\w+)\.glb$/)[1]].map(({ name }) => name);
    assert.deepEqual(row.rootNames, names);
    assert.deepEqual(row.farRootNames, names.map(name => name + settings.farSuffix));
    assert.ok(geologicalRockFamily(row.family));
  }
});

test('a rock is baked the same each time, on the ground, within its triangles and its height', async () => {
  const [kind, [rock]] = Object.entries(kinds)[0];
  const [first, second] = await Promise.all([stoneLabDocument(kind, [rock], settings), stoneLabDocument(kind, [rock], settings)]);
  const meshes = document => document.getRoot().listMeshes().map(mesh => mesh.listPrimitives()[0]);
  const [near, far] = meshes(first);
  assert.deepEqual(near.listSemantics(), ['POSITION', 'NORMAL', 'COLOR_0']);
  assert.deepEqual(near.getAttribute('POSITION').getArray(), meshes(second)[0].getAttribute('POSITION').getArray());
  assert.ok(far.getIndices().getCount() < near.getIndices().getCount());
  const { least, most } = { least: near.getAttribute('POSITION').getMin([]), most: near.getAttribute('POSITION').getMax([]) };
  assert.ok(Math.abs(least[1]) < 1e-6);
  assert.ok(Math.abs(Math.max(most[0] - least[0], most[2] - least[2]) - rock.width) < 1e-4);
  await assert.rejects(stoneLabDocument(kind, [rock], { ...settings, maxTriangles: { near: 100, far: 100 } }), /allows 100/);
  await assert.rejects(stoneLabDocument(kind, [rock], { ...settings, maxHeightRatio: 0.1 }), /choose another seed/);
});

test('each biome has rocks of one kind of the lab, or the painted ones, and never both', () => {
  const lab = standing(surfaceOf('lab')), authored = standing(surfaceOf('authored'));
  assert.ok(lab.every(row => row.set === 'lab') && authored.every(row => row.set === 'authored'));
  for (const tile of BIOMES) assert.equal(lab.filter(row => row.tileIds.includes(tile)).length, 1, `terrain ${tile}`);
  assert.equal(surfaceOf('lab').rocks.fractured, false);
  assert.equal(surfaceOf('authored').rocks.fractured, true);
});

test('a rock the user added stands whichever set is placed', () => {
  const surface = structuredClone(stylizedSurface), own = { id: 'local-rock', scene: 'blob:rock', scale: 1 };
  surface.assets.rockVariants.push(own);
  placeRockSet(surface, 'lab');
  assert.equal(surface.assets.rockVariants.at(-1), own);
});

test('the set that is not placed is neither loaded nor picked, and a biome of nobody takes the fallback', () => {
  const { assets: { rockVariants: rows } } = surfaceOf('lab'), select = selectorOf(rows);
  for (const [tile, id] of [[1, 'lab-sandstone'], [4, 'lab-limestone'], [8, 'lab-basalt'], [10, 'lab-granite'], [77, 'lab-basalt']]) {
    for (const roll of [0, 0.5, 0.99]) assert.equal(rows[select(roll, tile)].id, id);
    assert.deepEqual([...requiredVariantKeys({ definitions: rows, tileIds: new Set([tile]) })].sort(), [...new Set([id, 'lab-basalt'])].sort());
  }
});
