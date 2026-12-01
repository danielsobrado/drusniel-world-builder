#!/usr/bin/env node
/**
 * Writes src/editor/stylized/lod/treeAtlasColors.js: the mean linear colour of
 * each luminance quartile of a tree base-colour atlas's opaque texels, per GLB
 * and material. Tree proxies shade those colours the way the near crown shades
 * its atlas. The atlases ship
 * as KTX2, which the browser cannot read back, so it is measured here.
 *
 * Run after adding or re-texturing a tree GLB: node scripts/generate-tree-atlas-colors.mjs
 */
import { readFile, readdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { publishTreeAtlasColors } from './lib/tree-atlas-colors-output.mjs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const { values } = parseArgs({ options: { check: { type: 'boolean', default: false } } });
const root = path.resolve(import.meta.dirname, '..');
const OUTPUT = path.join(root, 'src/editor/stylized/lod/treeAtlasColors.js');
const SCENES = ['assets/grass-scene.glb'];
const TREE_DIRECTORY = 'assets/trees';
const RGBA32 = 13;
/** Texels at or above this alpha are leaf, matching the crowns' cutout. */
const OPAQUE_ALPHA = 128;
/** The level read: small enough to be quick, large enough to average fairly. */
const READ_WIDTH = 128;
/** Equal-count luminance bands stored per atlas. */
const QUANTILES = 4;

async function loadBasis() {
  const directory = path.join(root, 'node_modules/three/examples/jsm/libs/basis/');
  const source = await readFile(path.join(directory, 'basis_transcoder.js'), 'utf8');
  const module = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', `${source};module.exports=BASIS;`)(
    module, module.exports, createRequire(import.meta.url), directory);
  const basis = await module.exports({ wasmBinary: await readFile(path.join(directory, 'basis_transcoder.wasm')) });
  basis.initializeBasis();
  return basis;
}

const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

const linear = (value) => {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

function opaqueQuantiles(basis, bytes) {
  const file = new basis.KTX2File(bytes);
  try {
    if (!file.isValid() || !file.startTranscoding()) return null;
    let level = 0;
    while (level + 1 < file.getLevels() && file.getImageLevelInfo(level, 0, 0).origWidth > READ_WIDTH) level++;
    const texels = new Uint8Array(file.getImageTranscodedSizeInBytes(level, 0, 0, RGBA32));
    if (!file.transcodeImage(texels, level, 0, 0, RGBA32, 0, -1, -1)) return null;
    const opaque = [];
    for (let i = 0; i < texels.length; i += 4) {
      if (texels[i + 3] >= OPAQUE_ALPHA) opaque.push([0, 1, 2].map((c) => linear(texels[i + c])));
    }
    if (opaque.length < QUANTILES) return null;
    // The canopy grade is nonlinear in luminance, so a proxy grades each quantile and averages.
    opaque.sort((a, b) => luminance(a) - luminance(b));
    return Array.from({ length: QUANTILES }, (_, q) => {
      const bucket = opaque.slice(Math.floor(q * opaque.length / QUANTILES), Math.floor((q + 1) * opaque.length / QUANTILES));
      return [0, 1, 2].map((c) => Number((bucket.reduce((sum, texel) => sum + texel[c], 0) / bucket.length).toFixed(4)));
    });
  } finally {
    file.close();
    file.delete();
  }
}

async function treeScenes() {
  const entries = await readdir(path.join(root, 'public', TREE_DIRECTORY), { recursive: true });
  return [...SCENES, ...entries.filter((entry) => entry.endsWith('.glb'))
    .map((entry) => `${TREE_DIRECTORY}/${entry.replaceAll('\\', '/')}`)].sort();
}

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const basis = await loadBasis();
const colors = Object.create(null);
for (const scene of await treeScenes()) {
  const document = await io.read(path.join(root, 'public', scene));
  for (const material of document.getRoot().listMaterials()) {
    const texture = material.getBaseColorTexture();
    if (texture?.getMimeType() !== 'image/ktx2') continue;
    const bands = opaqueQuantiles(basis, texture.getImage());
    if (!bands) throw new Error(`Cannot measure KTX2 atlas: ${scene} / ${material.getName()}`);
    const materials = colors[`/${scene}`] ??= Object.create(null);
    const name = material.getName();
    if (Object.hasOwn(materials, name) && JSON.stringify(materials[name]) !== JSON.stringify(bands)) {
      throw new Error(`Ambiguous atlas material name: ${scene} / ${name}`);
    }
    materials[name] = bands;
  }
}
await publishTreeAtlasColors(OUTPUT, colors, { check: values.check });
console.log(`${values.check ? 'Validated' : 'Wrote'} ${path.relative(root, OUTPUT)}: ${Object.keys(colors).length} scenes.`);
