#!/usr/bin/env node
/** Grows the trees of config/valleys-trees.yaml and writes one GLB to a species, the sources of optimize:runtime-assets. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { load } from 'js-yaml';
import { replaceFileAtomically } from './lib/donor-tree-prepare.mjs';
import { valleysTreeDocument } from './lib/valleys-trees.mjs';

const root = path.resolve(import.meta.dirname, '..');
const { output, species, ...settings } = load(await readFile(path.join(root, 'config/valleys-trees.yaml'), 'utf8'));
const io = new NodeIO();
for (const [id, definition] of Object.entries(species)) {
  const file = path.join(output, `${id}.glb`), bytes = await io.writeBinary(await valleysTreeDocument(id, definition, settings));
  replaceFileAtomically(bytes, path.join(root, file));
  console.log(`${file}: ${definition.trees.length} trees, ${Math.round(bytes.length / 1024)} KiB`);
}
