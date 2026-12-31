#!/usr/bin/env node
/** Bakes the rocks of config/stone-lab-rocks.yaml and writes one GLB to a kind, the sources of optimize:runtime-assets. */
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { load } from 'js-yaml';
import { replaceFileAtomically } from './lib/donor-tree-prepare.mjs';
import { stoneLabDocument } from './lib/stone-lab-rocks.mjs';

const root = path.resolve(import.meta.dirname, '..');
const { output, kinds, ...settings } = load(await readFile(path.join(root, 'config/stone-lab-rocks.yaml'), 'utf8'));
const io = new NodeIO(), outputs = [];
for (const [kind, rocks] of Object.entries(kinds)) {
  outputs.push({ file: path.join(output, `${kind}.glb`), bytes: await io.writeBinary(await stoneLabDocument(kind, rocks, settings)), count: rocks.length });
}
await mkdir(path.join(root, output), { recursive: true });
// Every kind is made before any existing source is replaced.
for (const { file, bytes, count } of outputs) {
  replaceFileAtomically(bytes, path.join(root, file));
  console.log(`${file}: ${count} rocks, ${Math.round(bytes.length / 1024)} KiB`);
}
