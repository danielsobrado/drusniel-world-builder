/**
 * Gives each meadow tree (tree1–tree9) its own crown: a lean that grows with height
 * and one side fuller than the other, so nine donors rotated at random stop reading
 * as one silhouette (2026-12-04 review: "several trees share similar silhouettes").
 *
 * One smooth field moves every vertex — bark and leaf cards alike — so cards stay on
 * their branches. Runs last, after `prepare-meadow-tree-assets` and the Blender bark
 * repair, on `assets/runtime-sources/trees/meadow`; a version marker in the asset's
 * extras makes a second run a no-op. Changing the tree meshes changes the impostor
 * sources: run `npm run optimize:runtime-assets` and `npm run bake:impostors` after.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

export const CROWN_SHAPE_VERSION = 2;
/** Height share below which the trunk stays put. */
const CROWN_START = 0.3;

/** Deterministic per-tree parameters: lean direction and size, and the fuller side. */
export function crownShape(index) {
  const hash = (salt) => {
    const x = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  return {
    leanAngle: hash(1) * Math.PI * 2,
    // v1's 3-8 % lean and 10-22 % fullness moved a crown's reach by 1-3 of ~40: unseen.
    lean: 0.05 + 0.07 * hash(2),
    fullAngle: hash(3) * Math.PI * 2,
    fullness: 0.22 + 0.18 * hash(4),
  };
}

/** Moves one point [x, y (up), z] of a tree `height` tall by `shape`. */
export function shapePoint([x, y, z], height, shape) {
  const t = Math.min(1, Math.max(0, (y / height - CROWN_START) / (1 - CROWN_START)));
  const s = t * t * (3 - 2 * t);
  const radial = 1 + shape.fullness * s * Math.cos(Math.atan2(z, x) - shape.fullAngle);
  const lean = shape.lean * height * s * s;
  return [x * radial + Math.cos(shape.leanAngle) * lean, y, z * radial + Math.sin(shape.leanAngle) * lean];
}

async function shapeTree(io, file, index) {
  const document = await io.read(file);
  const root = document.getRoot();
  const extras = root.getAsset().extras ?? {};
  if (extras.crownShape === CROWN_SHAPE_VERSION) return 'already shaped';
  let height = 0;
  const positions = new Set();
  for (const mesh of root.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute('POSITION');
      positions.add(position);
      for (let i = 0; i < position.getCount(); i += 1) height = Math.max(height, position.getElement(i, [])[1]);
    }
  }
  const shape = crownShape(index);
  for (const position of positions) {
    for (let i = 0; i < position.getCount(); i += 1) position.setElement(i, shapePoint(position.getElement(i, []), height, shape));
  }
  root.getAsset().extras = { ...extras, crownShape: CROWN_SHAPE_VERSION };
  await io.write(file, document);
  return `lean ${shape.lean.toFixed(3)}, fullness ${shape.fullness.toFixed(3)}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  for (let index = 1; index <= 9; index += 1) {
    const file = path.join(root, 'assets', 'runtime-sources', 'trees', 'meadow', `tree${index}.glb`);
    console.log(`tree${index}: ${await shapeTree(io, file, index)}`);
  }
}
