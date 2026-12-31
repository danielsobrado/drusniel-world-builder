#!/usr/bin/env node
/** Writes the trees of config/grove-trees.yaml as a GLB, a source of optimize:runtime-assets. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { load } from 'js-yaml';
import { replaceFileAtomically } from './lib/donor-tree-prepare.mjs';
import { groveTreeDocument } from './lib/grove-trees.mjs';

const root = path.resolve(import.meta.dirname, '..');
const { output, ...settings } = load(await readFile(path.join(root, 'config/grove-trees.yaml'), 'utf8'));
const bytes = await new NodeIO().writeBinary(await groveTreeDocument(settings));
replaceFileAtomically(bytes, path.join(root, output));
console.log(`${output}: ${settings.trees.length} trees, ${Math.round(bytes.length / 1024)} KiB`);
