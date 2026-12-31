import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { load } from 'js-yaml';
import { findSpecies } from '@drusniel/procedural-valleys';
import { leafPicture, valleysTreeDocument } from '../scripts/lib/valleys-trees.mjs';
import { resolveLabsConfig } from '../src/config/LabsConfig.js';
import { grownTreeTiles } from '../src/editor/stylized/forest/grownTreeTiles.js';
import { createSpeciesPrototypeIndex } from '../src/editor/stylized/forest/ForestSpeciesGeometry.js';
import { ForestSpeciesRegistry } from '../src/editor/stylized/forest/ForestSpeciesRegistry.js';

const yaml = async file => load(await readFile(new URL(`../${file}`, import.meta.url), 'utf8'));
const { species, output, ...settings } = await yaml('config/valleys-trees.yaml');
const labs = await yaml('config/labs.yaml');
const { assets } = (await yaml('editor.config.yaml')).stylizedSurface;
const grownRows = assets.treeVariants.filter(row => row.grown === 'valleys');
const small = { ...settings, leafPixels: 32, barkPixels: 32 };

test('every grown species is drawn by one row that names each of its trees', () => {
  assert.deepEqual(grownRows.map(row => row.scene).sort(),
    Object.keys(species).map(id => `/assets/trees/valleys/${id}.glb`).sort());
  for (const row of grownRows) {
    const id = row.scene.match(/(\w+)\.glb$/)[1];
    assert.deepEqual(row.prototypeGroups, species[id].trees.map(({ name }) => [name]));
    assert.deepEqual([row.trunkMaterial, row.leafMaterial], [settings.materials.bark, settings.materials.leaves]);
    assert.deepEqual(row.preferredTileIds, row.tileIds, 'a grown tree takes its biome over from the authored ones');
  }
});

test('a species grows the same each time, within its triangle limit, with only the attributes the game reads', async () => {
  const [id, definition] = Object.entries(species)[0];
  const [first, second] = await Promise.all([valleysTreeDocument(id, definition, small), valleysTreeDocument(id, definition, small)]);
  const primitives = document => document.getRoot().listMeshes().flatMap(mesh => mesh.listPrimitives());
  assert.equal(primitives(first).length, definition.trees.length * 2);
  primitives(first).forEach((primitive, index) => {
    assert.deepEqual(primitive.listSemantics(), ['POSITION', 'NORMAL', 'TEXCOORD_0']);
    assert.deepEqual(primitive.getAttribute('POSITION').getArray(), primitives(second)[index].getAttribute('POSITION').getArray());
  });
  await assert.rejects(valleysTreeDocument(id, definition, { ...small, maxTriangles: 100 }), /allows 100/);
});

test('the share of turned leaves goes from summer to autumn colours', () => {
  const redness = turned => {
    const { data } = leafPicture(findSpecies('maple'), { size: 64, turned, look: settings.look });
    let sum = 0;
    for (let at = 0; at < data.length; at += 4) if (data[at + 3] > 128) sum += data[at] - data[at + 1];
    return sum;
  };
  assert.ok(redness(0) < redness(0.5) && redness(0.5) < redness(1));
});

test('grown trees stand only in the biomes the labs settings name', () => {
  const row = { grown: 'valleys', tileIds: [6, 8] };
  assert.deepEqual(grownTreeTiles(row, row.tileIds, { valleys: [6], groves: [8] }), [6]);
  assert.deepEqual(grownTreeTiles(row, row.tileIds, { valleys: [] }), []);
  assert.deepEqual(grownTreeTiles({ tileIds: [6] }, [6], {}), [6], 'authored trees do not depend on the setting');
  assert.deepEqual(resolveLabsConfig(labs, { search: '?valleys=0' }).grownTreeBiomes, { valleys: [], groves: labs.groveBiomes });
  assert.deepEqual(resolveLabsConfig(labs, { search: '?groveTrees=0' }).grownTreeBiomes, { valleys: labs.valleysBiomes, groves: [] });
  for (const key of ['valleysBiomes', 'groveBiomes']) assert.throws(() => resolveLabsConfig({ ...labs, [key]: ['forest'] }), new RegExp(key));
});

test('a biome without grown trees draws the authored ones, and never both', () => {
  const index = createSpeciesPrototypeIndex({ glbPrototypeCount: 1, generatedSpeciesIds: [],
    additionalPrototypeIndicesBySpecies: new Map([['broadleaf_round', [1, 2]]]) });
  const drawn = biomes => {
    const tiles = grownTreeTiles({ grown: 'valleys' }, [6], { valleys: biomes });
    return new ForestSpeciesRegistry({ prototypeIndexBySpecies: index,
      prototypeTileIds: new Map([[1, new Set([6])], [2, new Set(tiles)]]),
      prototypePreferredTileIds: new Map([[2, new Set(tiles)]]) }).prototypesFor('broadleaf_round', 6);
  };
  assert.deepEqual(drawn([6]), [2]);
  assert.deepEqual(drawn([]), [1]);
});
