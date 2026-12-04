import sharp from 'sharp';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

async function atlasTile(input, size, gutter, opaque) {
  let image = sharp(input).resize(size, size, { fit: 'fill' });
  if (opaque) image = image.removeAlpha();
  const data = await image.ensureAlpha().png().toBuffer();
  return sharp(data).extend({ top: gutter, bottom: gutter, left: gutter, right: gutter, extendWith: 'copy' }).png().toBuffer();
}

export async function createShrubAtlas(recipe, { tileSize, gutter }) {
  const size = tileSize - 2 * gutter;
  const [bark, leaf] = await Promise.all([
    atlasTile(recipe.bark, size, gutter, true),
    atlasTile(recipe.leaf, size, gutter, false),
  ]);
  return sharp({create: {width: tileSize * 2, height: tileSize, channels: 4, background: {r: 0, g: 0, b: 0, alpha: 0}}})
    .composite([{input: bark, left: 0, top: 0}, {input: leaf, left: tileSize, top: 0}]).png().toBuffer();
}

function remap(geometry, tile, {tileSize, gutter}) {
  const uv = geometry.getAttribute('uv');
  const size = tileSize - 2 * gutter - 1;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    if (u < -1e-5 || u > 1 + 1e-5 || v < -1e-5 || v > 1 + 1e-5) throw new Error('Shrub atlas expects a single source UV tile.');
    uv.setXY(i, (tile * tileSize + gutter + 0.5 + u * size) / (2 * tileSize),
      (gutter + 0.5 + v * size) / tileSize);
  }
}

export function mergeShrubGeometry(lod, settings) {
  const branches = lod.branches.clone(), leaves = lod.leaves.clone();
  try {
    remap(branches, 0, settings);
    remap(leaves, 1, settings);
    const merged = mergeGeometries([branches, leaves], false);
    if (!merged) throw new Error('Could not merge shrub geometry.');
    return merged;
  } finally {
    branches.dispose();
    leaves.dispose();
  }
}
