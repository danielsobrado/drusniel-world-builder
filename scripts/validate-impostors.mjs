import { access, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import yaml from 'js-yaml';
import { gunzipSync } from 'node:zlib';
import sharp from 'sharp';
import { validateImpostorKtx2 } from './lib/impostor-ktx2-validation.mjs';
import { validateTreeImpostorSourceInputs } from './lib/tree-impostor-source-inputs.mjs';
import {
  validateTreeImpostorManifest,
  TREE_IMPOSTOR_MANIFEST_VERSION,
} from '../src/editor/stylized/impostor/TreeImpostorManifest.js';
import { TREE_NORMAL_MASK_FLOOR_BYTE } from '../src/editor/stylized/impostor/TreeImpostorNormalEncoding.js';
import { validateTreeNormalPixels } from './lib/tree-impostor-normal-validation.mjs';

const CONFIG_PATH = resolve('editor.config.yaml');
const rootOption = process.argv.indexOf('--public-root');
const publicRoot = rootOption < 0 ? 'public' : process.argv[rootOption + 1];
const MANIFEST_PATH = resolve(publicRoot, 'assets/impostors/trees/manifest.json');
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const REQUIRED = process.argv.includes('--required');
const VISIBLE_ALPHA = 127;

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function publicPath(path) {
  return resolve(publicRoot, path.slice(1));
}

function pngSize(buffer, label) {
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error(`${label} is not a valid PNG.`);
  }
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

async function alphaCoverage(buffer, label, cutoff = VISIBLE_ALPHA) {
  const { data, info } = await sharp(buffer, { failOn: 'error' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 4) {
    throw new Error(`${label} could not be decoded as RGBA.`);
  }
  let visible = 0;
  for (let offset = 3; offset < data.length; offset += info.channels) {
    if (data[offset] > cutoff) visible += 1;
  }
  return visible;
}

async function runtimeBakeEnabled() {
  const config = yaml.load(await readFile(CONFIG_PATH, 'utf8'));
  const settings = config?.stylizedSurface?.lod?.impostor;
  return settings?.enabled !== false && settings?.runtimeBake !== false;
}

async function main() {
  if (!await exists(MANIFEST_PATH)) {
    if (REQUIRED) {
      throw new Error(`Required tree impostor manifest is missing: ${MANIFEST_PATH}`);
    }
    const fallback = await runtimeBakeEnabled()
      ? 'runtime bake fallback remains enabled'
      : 'runtime will use the readback-free low-poly proxy fallback';
    console.log(`tree impostor manifest not present; ${fallback}`);
    return;
  }
  const manifest = validateTreeImpostorManifest(
    JSON.parse(await readFile(MANIFEST_PATH, 'utf8')),
    { allowLegacy: !REQUIRED },
  );
  if (manifest.requiresRuntimeBake && !await runtimeBakeEnabled()) {
    throw new Error(
      `Tree impostor manifest v${manifest.version} requires runtime bake, but runtimeBake is disabled.`,
    );
  }

  if (REQUIRED) await validateTreeImpostorSourceInputs(manifest);

  for (const prototype of manifest.prototypes) {
    if (prototype.albedoMips) {
      const data = gunzipSync(await readFile(publicPath(prototype.albedoMips)));
      if (data.length < 16 || data.readUInt32LE(0) !== 0x50494d46) throw new Error('Invalid foliage mip header.');
      let w = data.readUInt32LE(4), h = data.readUInt32LE(8), bytes = 16;
      const count = data.readUInt32LE(12);
      if (!w || !h || count !== Math.floor(Math.log2(Math.max(w, h))) + 1) throw new Error('Invalid foliage mip dimensions.');
      for (let i = 0; i < count; i++) { bytes += w * h * 4; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); }
      if (bytes !== data.length) throw new Error('Invalid foliage mip payload size.');
    }
    const expectedWidth = prototype.columns * prototype.tileSize;
    const expectedHeight = prototype.rows * prototype.tileSize;
    const buffers = {};
    for (const field of ['albedo', 'normal']) {
      const path = publicPath(prototype[field]);
      const buffer = await readFile(path);
      buffers[field] = buffer;
      const size = pngSize(buffer, `${field} atlas ${path}`);
      if (size.width !== expectedWidth || size.height !== expectedHeight) {
        throw new Error(
          `${field} atlas ${path} is ${size.width}×${size.height}; expected ${expectedWidth}×${expectedHeight}.`,
        );
      }
    }
    if (manifest.requiresRuntimeBake) continue;

    if (prototype.albedoKtx2) {
      validateImpostorKtx2(await readFile(publicPath(prototype.albedoKtx2)), buffers.albedo, prototype);
    } else if (REQUIRED) {
      throw new Error(`Required compressed foliage atlas is missing for prototype ${prototype.prototypeIndex}.`);
    }

    const albedoPixels = await alphaCoverage(buffers.albedo, `albedo atlas ${prototype.albedo}`);
    const foliagePixels = await alphaCoverage(buffers.normal, `normal atlas ${prototype.normal}`, TREE_NORMAL_MASK_FLOOR_BYTE);
    const decode = buffer => sharp(buffer).ensureAlpha().raw().toBuffer();
    const pixels = await Promise.all([decode(buffers.albedo), decode(buffers.normal)]);
    validateTreeNormalPixels(...pixels, `normal atlas ${prototype.prototypeIndex}`);
    if (albedoPixels === 0) {
      throw new Error(`Albedo atlas ${prototype.albedo} contains no visible tree pixels.`);
    }
    if (foliagePixels === 0 || foliagePixels >= albedoPixels) {
      throw new Error(
        `Normal atlas ${prototype.normal} alpha is not a foliage-only mask (${foliagePixels}/${albedoPixels} visible pixels).`,
      );
    }
  }

  const mode = manifest.requiresRuntimeBake
    ? `legacy v${manifest.version}; exact runtime v${TREE_IMPOSTOR_MANIFEST_VERSION} bake enabled`
    : manifest.normalEncoding;
  console.log(
    `validated ${manifest.prototypes.length} tree impostor prototypes (${manifest.sourceSignature}; ${mode})`,
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
