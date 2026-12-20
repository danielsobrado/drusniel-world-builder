// Decodes the P1 noise sources: the first UTF-8 byte-sorted regular PNG of each named
// directory of the CC0 library, verified 512², red/255 as scalar data (ICC ignored).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import sharp from 'sharp';

const REQUIRED_SIDE = 512;

function firstPng(dir) {
  return readdirSync(dir)
    .filter(name => name.toLowerCase().endsWith('.png') && statSync(join(dir, name)).isFile())
    .sort((a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')))[0] ?? null;
}

/**
 * @returns {Promise<{ sources: Record<string, object>, missing: Record<string, string> }>}
 */
export async function loadNoiseSources(root, libraryDir, names) {
  const sources = {};
  const missing = {};
  for (const name of [...new Set(names)].sort()) {
    const dir = join(root, libraryDir, name);
    const file = existsSync(dir) ? firstPng(dir) : null;
    if (!file) {
      missing[name] = `no PNG in ${libraryDir}/${name}`;
      continue;
    }
    const path = join(dir, file);
    const encoded = readFileSync(path);
    const { data, info } = await sharp(encoded).raw().toBuffer({ resolveWithObject: true });
    if (info.width !== REQUIRED_SIDE || info.height !== REQUIRED_SIDE) {
      missing[name] = `${file} is ${info.width}x${info.height}, not ${REQUIRED_SIDE}²`;
      continue;
    }
    const red = new Float64Array(info.width * info.height);
    for (let i = 0; i < red.length; i += 1) red[i] = data[i * info.channels] / 255;
    sources[name] = {
      red,
      side: info.width,
      path: relative(root, path).split('\\').join('/'),
      sha256: createHash('sha256').update(encoded).digest('hex'),
    };
  }
  return { sources, missing };
}
