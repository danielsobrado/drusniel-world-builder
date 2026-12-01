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
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { load } from 'js-yaml';
import sharp from 'sharp';
import { BARK_PROFILES, createProceduralBarkPixels } from '../src/editor/stylized/forest/ProceduralBarkTextures.js';

const root = path.resolve(import.meta.dirname, '..');
const OUTPUT = path.join(root, 'src/editor/stylized/lod/treeAtlasColors.js');
const SCENES = ['assets/grass-scene.glb'];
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

async function barkProfileColors() {
  const config = load(await readFile(path.join(root, 'editor.config.yaml'), 'utf8'));
  const scans = config.stylizedSurface?.assets?.barkScans ?? {};
  const stats = {};
  for (const profile of Object.keys(BARK_PROFILES).sort()) {
    stats[profile] = scans[profile]
      ? barkStats(await sharp(path.join(root, 'public', `${scans[profile]}-albedo-height.png`)).ensureAlpha().raw().toBuffer())
      : barkStats(createProceduralBarkPixels({ profile }).albedoHeight);
  }
  return stats;
}

async function plantScenes() {
  const scenes = [...SCENES];
  for (const directory of PLANT_DIRECTORIES) {
    const entries = await readdir(path.join(root, 'public', directory), { recursive: true });
    scenes.push(...entries.filter((entry) => entry.endsWith('.glb'))
      .map((entry) => `${directory}/${entry.replaceAll('\\', '/')}`));
  }
  return scenes.sort();
}

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const basis = await loadBasis();
const colors = {};
for (const scene of await plantScenes()) {
  const document = await io.read(path.join(root, 'public', scene));
  for (const material of document.getRoot().listMaterials()) {
    const texture = material.getBaseColorTexture();
    if (texture?.getMimeType() !== 'image/ktx2') continue;
    const bands = opaqueQuantiles(basis, texture.getImage());
    if (bands) (colors[`/${scene}`] ??= {})[material.getName()] = bands;
  }
}
const table = Object.entries(colors).map(([scene, materials]) => `  ${JSON.stringify(scene)}: {\n${
  Object.entries(materials).map(([name, bands]) => `    ${JSON.stringify(name)}: [${
    bands.map((rgb) => `[${rgb.join(', ')}]`).join(', ')}],`).join('\n')}\n  },`).join('\n');
const barks = Object.entries(await barkProfileColors())
  .map(([profile, stats]) => `  ${profile}: ${JSON.stringify(stats).replaceAll(',', ', ').replaceAll(':', ': ')},`).join('\n');
await writeFile(OUTPUT, `// Generated by scripts/generate-tree-atlas-colors.mjs; do not edit.
/** Each tree and bush atlas's opaque texels as four luminance quartiles' mean linear colours, by scene URL and material name. */
export const TREE_ATLAS_COLORS = Object.freeze({\n${table}\n});

/** @returns {number[][] | null} four [r, g, b, green mask] quartile means in linear light, before the material's colour factor */
export function treeAtlasColor(sceneUrl, materialName) {
  return TREE_ATLAS_COLORS[sceneUrl]?.[materialName] ?? null;
}

/** Each bark profile's albedo-height pair as its shader reads it: mean squared albedo and mean height. */
export const BARK_PROFILE_COLORS = Object.freeze({\n${barks}\n});
`);
console.log(`Wrote ${path.relative(root, OUTPUT)}: ${Object.keys(colors).length} scenes.`);
