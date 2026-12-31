#!/usr/bin/env node
/** Grows the trees of config/valleys-trees.yaml and writes one GLB to a species, the sources of optimize:runtime-assets. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { crown } from '../src/config/CrownFinish.generated.js';
import { NodeIO } from '@gltf-transform/core';
import { load } from 'js-yaml';
import { replaceFileAtomically } from './lib/donor-tree-prepare.mjs';
import { valleysTreeDocument } from './lib/valleys-trees.mjs';

const root = path.resolve(import.meta.dirname, '..');
const { output, species, ...settings } = load(await readFile(path.join(root, 'config/valleys-trees.yaml'), 'utf8'));
if (process.argv.includes('--groves')) settings.massing = crown.mass;
if (process.argv.includes('--branches')) settings.branches.enabled = true;
const io = new NodeIO();
const outputs = [];
for (const [id, definition] of Object.entries(species)) {
  if (process.argv.includes('--roots')) Object.assign(definition.shape, settings.roots);
  if (process.argv.includes('--silhouettes')) Object.assign(definition.shape, settings.silhouettes[id]);
  if (process.argv.includes('--stand')) {
    definition.trees = definition.trees.map((tree, index) => {
      const variant = settings.standVariants[index % settings.standVariants.length];
      return { ...tree, age: variant.age, shape: variant.shape };
    });
  }
  const file = path.join(output, `${id}.glb`), bytes = await io.writeBinary(await valleysTreeDocument(id, definition, settings));
  outputs.push({ file, bytes, count: definition.trees.length });
}
// Validate every species before replacing any existing source.
for (const { file, bytes, count } of outputs) {
  replaceFileAtomically(bytes, path.join(root, file));
  console.log(`${file}: ${count} trees, ${Math.round(bytes.length / 1024)} KiB`);
}
