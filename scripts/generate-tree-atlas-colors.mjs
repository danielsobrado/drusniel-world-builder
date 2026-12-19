#!/usr/bin/env node
/**
 * Writes src/editor/stylized/lod/treeAtlasColors.js: the mean linear colour of
 * each luminance quartile of a tree or bush base-colour atlas's opaque texels,
 * per GLB and material. Tree and bush proxies shade those colours the way the
 * near crown or bush shades its atlas. The atlases ship as KTX2, which the browser cannot read back, so
 * they are measured here. Also writes each bark profile's mean decoded albedo
 * and height (its scan where one is configured, else the procedural pair), so
 * proxy trunks take the near trunk's colour.
 *
 * Run after adding or re-texturing a tree or bush GLB, or a bark scan: node scripts/generate-tree-atlas-colors.mjs
 */
import { readFile, readdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { publishTreeAtlasColors, requirePlantScenes } from './lib/tree-atlas-colors-output.mjs';
import { buildMaterialUvCoverageMask } from './lib/uv-atlas-coverage.mjs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { load } from 'js-yaml';
import sharp from 'sharp';
import { BARK_PROFILES, createProceduralBarkPixels } from '../src/editor/stylized/forest/ProceduralBarkTextures.js';

const { values } = parseArgs({ options: { check: { type: 'boolean', default: false } } });
const root = path.resolve(import.meta.dirname, '..');
const OUTPUT = path.join(root, 'src/editor/stylized/lod/treeAtlasColors.js');
const PLANT_DIRECTORIES = ['assets/trees', 'assets/bushes'];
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

/** authoredGreenMask (foliagePalette.js) on one texel, assuming a white colour factor. */
const greenMask = ([r, g, b]) => {
  const t = Math.min(1, Math.max(0, (g - Math.max(r, b) - 0.005) / (0.06 - 0.005)));
  return t * t * (3 - 2 * t);
};

const linear = (value) => {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

function opaqueQuantiles(basis, bytes, document, material) {
  const file = new basis.KTX2File(bytes);
  try {
    if (!file.isValid() || !file.startTranscoding()) return null;
    let level = 0;
    while (level + 1 < file.getLevels() && file.getImageLevelInfo(level, 0, 0).origWidth > READ_WIDTH) level++;
    const info = file.getImageLevelInfo(level, 0, 0);
    const texels = new Uint8Array(file.getImageTranscodedSizeInBytes(level, 0, 0, RGBA32));
    if (!file.transcodeImage(texels, level, 0, 0, RGBA32, 0, -1, -1)) return null;
    const coverage = document && material
      ? buildMaterialUvCoverageMask(document, material, info.origWidth, info.origHeight)
      : null;
    const collect = (useCoverage) => {
      const list = [];
      for (let p = 0; p < info.origWidth * info.origHeight; p++) {
        if (useCoverage && !coverage[p]) continue;
        const i = p * 4;
        if (texels[i + 3] >= OPAQUE_ALPHA) list.push([0, 1, 2].map((c) => linear(texels[i + c])));
      }
      return list;
    };
    const coveredOpaque = coverage ? collect(true) : [];
    const opaque = coveredOpaque.length >= QUANTILES ? coveredOpaque : collect(false);
    if (opaque.length < QUANTILES) return null;
    // The canopy grade is nonlinear in luminance, so a proxy grades each quantile and averages.
    opaque.sort((a, b) => luminance(a) - luminance(b));
    // A 4th channel per band: its texels' mean green-leaf mask, since averaging green
    // and brown texels yields a non-green mean that the mask would read as earth.
    return Array.from({ length: QUANTILES }, (_, q) => {
      const bucket = opaque.slice(Math.floor(q * opaque.length / QUANTILES), Math.floor((q + 1) * opaque.length / QUANTILES));
      const mean = (value) => Number((bucket.reduce((sum, texel) => sum + value(texel), 0) / bucket.length).toFixed(4));
      return [...[0, 1, 2].map((c) => mean((texel) => texel[c])), mean(greenMask)];
    });
  } finally {
    file.close();
    file.delete();
  }
}

/** Mean of the albedo-height pair as the bark shader reads it: albedo decoded by squaring, height raw. */
function barkStats(rgba) {
  const sum = [0, 0, 0, 0];
  for (let i = 0; i < rgba.length; i += 4) {
    for (let c = 0; c < 3; c++) sum[c] += (rgba[i + c] / 255) ** 2;
    sum[3] += rgba[i + 3] / 255;
  }
  const [r, g, b, height] = sum.map((value) => Number((value / (rgba.length / 4)).toFixed(4)));
  return { decoded: [r, g, b], height };
}

async function barkProfileColors(assets) {
  const scans = assets.barkScans ?? {};
  const stats = {};
  for (const profile of Object.keys(BARK_PROFILES).sort()) {
    stats[profile] = scans[profile]
      ? barkStats(await sharp(path.join(root, 'public', `${scans[profile]}-albedo-height.png`)).ensureAlpha().raw().toBuffer())
      : barkStats(createProceduralBarkPixels({ profile }).albedoHeight);
  }
  return stats;
}

async function plantScenes(primary) {
  const scenes = primary ? [primary.replace(/^\//, '')] : [];
  for (const directory of PLANT_DIRECTORIES) {
    const entries = await readdir(path.join(root, 'public', directory), { recursive: true });
    scenes.push(...entries.filter((entry) => entry.endsWith('.glb'))
      .map((entry) => `${directory}/${entry.replaceAll('\\', '/')}`));
  }
  return [...new Set(scenes)].sort();
}

const config = load(await readFile(path.join(root, 'editor.config.yaml'), 'utf8'));
const scenes = await plantScenes(config.stylizedSurface.assets.scene);
requirePlantScenes(config.stylizedSurface.assets, scenes);
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const basis = await loadBasis();
const colors = Object.create(null);
for (const scene of scenes) {
  const document = await io.read(path.join(root, 'public', scene));
  for (const material of document.getRoot().listMaterials()) {
    const texture = material.getBaseColorTexture();
    if (texture?.getMimeType() !== 'image/ktx2') continue;
    const bands = opaqueQuantiles(basis, texture.getImage(), document, material);
    if (!bands) throw new Error(`Cannot measure KTX2 atlas: ${scene} / ${material.getName()}`);
    const materials = colors[`/${scene}`] ??= Object.create(null);
    const name = material.getName();
    if (Object.hasOwn(materials, name) && JSON.stringify(materials[name]) !== JSON.stringify(bands)) {
      throw new Error(`Ambiguous atlas material name: ${scene} / ${name}`);
    }
    materials[name] = bands;
  }
}
await publishTreeAtlasColors(OUTPUT, colors, await barkProfileColors(config.stylizedSurface.assets), { check: values.check });
console.log(`${values.check ? 'Validated' : 'Wrote'} ${path.relative(root, OUTPUT)}: ${Object.keys(colors).length} scenes.`);
