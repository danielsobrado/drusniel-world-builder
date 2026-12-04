import { Document, NodeIO } from '@gltf-transform/core';
import { readFile } from 'node:fs/promises';
import { mergeShrubGeometry } from './shrub-atlas.mjs';

function addGeometry(doc, buffer, scene, name, geometry, material) {
  const primitive = doc.createPrimitive().setMaterial(material);
  for (const [attribute, semantic, type] of [
    ['position', 'POSITION', 'VEC3'], ['normal', 'NORMAL', 'VEC3'], ['uv', 'TEXCOORD_0', 'VEC2'],
  ]) {
    primitive.setAttribute(semantic, doc.createAccessor().setType(type).setArray(geometry.getAttribute(attribute).array).setBuffer(buffer));
  }
  primitive.setIndices(doc.createAccessor().setType('SCALAR').setArray(geometry.index.array).setBuffer(buffer));
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(primitive)));
}

async function texture(doc, file) {
  return doc.createTexture(file).setMimeType(file.endsWith('.png') ? 'image/png' : 'image/jpeg').setImage(await readFile(file));
}

export async function exportLod(recipe, lod, shrub = null) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene(recipe.id);
  doc.getRoot().setDefaultScene(scene);
  const root = doc.createNode(recipe.id);
  scene.addChild(root);
  if (recipe.species === 'shrub') {
    if (!shrub?.image || !shrub.settings) throw new Error('Missing shrub atlas.');
    const atlas = doc.createTexture('EZ shrub atlas').setMimeType('image/png').setImage(shrub.image);
    const material = doc.createMaterial('EZ shrub').setMetallicFactor(0).setRoughnessFactor(0.85)
      .setAlphaMode('MASK').setAlphaCutoff(recipe.alphaCutoff ?? 0.5).setDoubleSided(true).setBaseColorTexture(atlas);
    const geometry = mergeShrubGeometry(lod, shrub.settings);
    try {
      addGeometry(doc, buffer, root, 'shrub', geometry, material);
      return await new NodeIO().writeBinary(doc);
    } finally { geometry.dispose(); }
  }
  const bark = doc.createMaterial('EZ bark').setMetallicFactor(0).setRoughnessFactor(0.9).setBaseColorTexture(await texture(doc, recipe.bark));
  const leaf = doc.createMaterial('EZ leaves').setMetallicFactor(0).setRoughnessFactor(0.85)
    .setAlphaMode('MASK').setAlphaCutoff(recipe.alphaCutoff ?? 0.5).setDoubleSided(true).setBaseColorTexture(await texture(doc, recipe.leaf));
  addGeometry(doc, buffer, root, 'branches', lod.branches, bark);
  addGeometry(doc, buffer, root, 'leaves', lod.leaves, leaf);
  return new NodeIO().writeBinary(doc);
}
