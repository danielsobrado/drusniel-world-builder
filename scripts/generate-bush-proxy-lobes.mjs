#!/usr/bin/env node
/**
 * Writes src/editor/stylized/lod/bushProxyLobes.js: five proxy lobes per shrub GLB,
 * fitted to where its visible leaves are (scripts/lib/bush-proxy-lobes.mjs), so the
 * medium-distance proxy keeps the near shrub's silhouette and gaps. Each triangle
 * weighs by the share of it the alpha cutout keeps, read from the source GLB's PNG
 * atlas (assets/runtime-sources/bushes); the shipped atlas is KTX2. A shrub's stems
 * and leaves share one primitive and atlas, so the cutout is the only leaf signal.
 *
 * Run after adding or reshaping a shrub GLB: node scripts/generate-bush-proxy-lobes.mjs [--check]
 */
import { existsSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import { fitBushProxyLobes, triangleCoverage } from './lib/bush-proxy-lobes.mjs';

const { values } = parseArgs({ options: { check: { type: 'boolean', default: false } } });
const root = path.resolve(import.meta.dirname, '..');
const OUTPUT = path.join(root, 'src/editor/stylized/lod/bushProxyLobes.js');
const DIRECTORY = path.join(root, 'public/assets/bushes');
const SOURCES = path.join(root, 'assets/runtime-sources/bushes');
/**
 * Lobe radius trim for open plants whose lobes, even fitted, cover far more than their
 * sparse leaves: sqrt(1.3 / area) from the 2026-12-04 LOD gallery (proxy area over near,
 * `run-vegetation-lod-qa.mjs` perceptual gates), so each lands mid-band. Rerun the
 * gallery after changing an atlas or a mesh.
 */
const LOBE_RADIUS_TRIM = {
  'bush-meadow-scan-01.glb': 0.7, // area 2.64
  'bush-arid-ocotillo-01.glb': 0.89, // 1.64
  'bush-tropical-pachira-01.glb': 0.9, // 1.62
  'bush.glb': 0.92, // 1.53
};

function applyMatrix(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

/** A material's atlas alpha as one byte per texel, or null when nothing is cut out. */
async function atlasAlpha(material, cache) {
  const texture = material?.getBaseColorTexture();
  if (!texture || material.getAlphaMode() !== 'MASK') return null;
  if (!cache.has(texture)) {
    const { data, info } = await sharp(Buffer.from(texture.getImage())).ensureAlpha().extractChannel(3).raw()
      .toBuffer({ resolveWithObject: true });
    cache.set(texture, { data, width: info.width, height: info.height });
  }
  return cache.get(texture);
}

/**
 * Each visual mesh's world-space triangles and the share of each the cutout keeps
 * visible, in the order the runtime extracts prototypes.
 */
async function meshTriangles(document) {
  const alphas = new Map();
  const meshes = [];
  for (const node of document.getRoot().listNodes().filter((item) => item.getMesh())) {
    const matrix = node.getWorldMatrix();
    const triangles = [];
    const coverage = [];
    for (const primitive of node.getMesh().listPrimitives()) {
      const position = primitive.getAttribute('POSITION');
      const uv = primitive.getAttribute('TEXCOORD_0');
      const indices = primitive.getIndices();
      const count = indices ? indices.getCount() : position.getCount();
      const uvs = [];
      for (let i = 0; i < count; i += 1) {
        const index = indices ? indices.getScalar(i) : i;
        triangles.push(...applyMatrix(matrix, ...position.getElement(index, [])));
        if (uv) uvs.push(...uv.getElement(index, []));
      }
      const material = primitive.getMaterial();
      const alpha = uv ? await atlasAlpha(material, alphas) : null;
      const kept = alpha ? triangleCoverage(uvs, alpha, material.getAlphaCutoff()) : new Float32Array(count / 3).fill(1);
      coverage.push(...kept);
    }
    meshes.push({ triangles, coverage });
  }
  return meshes;
}

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const table = {};
for (const file of (await readdir(DIRECTORY)).filter((name) => name.endsWith('.glb')).sort()) {
  // The source carries the PNG atlas and float UVs; its meshes are the shipped ones before compression.
  const source = existsSync(path.join(SOURCES, file)) ? path.join(SOURCES, file) : path.join(DIRECTORY, file);
  const meshes = await meshTriangles(await io.read(source));
  const trim = LOBE_RADIUS_TRIM[file] ?? 1;
  meshes.forEach(({ triangles, coverage }, index) => {
    table[`${file}#${index}`] = fitBushProxyLobes(triangles, undefined, coverage)
      .map((lobe) => lobe.map((value, i) => (i >= 3 && i < 6 ? Math.round(value * trim * 1000) / 1000 : value)));
  });
}
const body = Object.entries(table)
  .map(([key, lobes]) => `  '${key}': [\n${lobes.map((lobe) => `    [${lobe.join(', ')}],`).join('\n')}\n  ],`)
  .join('\n');
const source = `// Generated by scripts/generate-bush-proxy-lobes.mjs. Do not edit.
// Five lobes per shrub mesh ('file.glb#meshIndex'), fitted to its visible leaves:
// [x, y, z, sx, sy, sz, rx, ry, rz] centred on its bounds, over its largest extent.
export const FITTED_BUSH_PROXY_LOBES = {
${body}
};
`;
if (values.check) {
  if ((await readFile(OUTPUT, 'utf8')) !== source) throw new Error(`${path.relative(root, OUTPUT)} is stale; rerun the generator.`);
} else {
  await writeFile(OUTPUT, source);
}
console.log(`${values.check ? 'Validated' : 'Wrote'} ${path.relative(root, OUTPUT)}: ${Object.keys(table).length} meshes.`);
