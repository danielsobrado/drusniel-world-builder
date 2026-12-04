import { Document, NodeIO } from '@gltf-transform/core';
import { createHash } from 'node:crypto';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export async function bundleShrubLods(inputs) {
  if (inputs.length !== 2) throw new Error('Expected near and proxy shrub GLBs.');
  const io = new NodeIO();
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('EZ shrub LODs');
  doc.getRoot().setDefaultScene(scene);
  let material, textureHash, cutoff;
  for (const [index, bytes] of inputs.entries()) {
    const input = await io.readBinary(bytes);
    const roots = input.getRoot().getDefaultScene()?.listChildren();
    const parts = roots?.[0]?.listChildren();
    const primitives = parts?.[0]?.getMesh()?.listPrimitives();
    if (roots?.length !== 1 || parts?.length !== 1 || primitives?.length !== 1) throw new Error('Invalid shrub hierarchy.');
    const p = primitives[0];
    const source = p.getMaterial();
    const texture = source?.getBaseColorTexture();
    const image = texture?.getImage();
    if (source?.getName() !== 'EZ shrub' || source.getAlphaMode() !== 'MASK' || !image || !p.getIndices()) {
      throw new Error('Invalid shrub material or geometry.');
    }
    if (!material) {
      textureHash = hash(image);
      cutoff = source.getAlphaCutoff();
      const atlas = doc.createTexture('EZ shrub atlas').setMimeType(texture.getMimeType()).setImage(image);
      material = doc.createMaterial('EZ shrub').setBaseColorTexture(atlas).setAlphaMode('MASK')
        .setAlphaCutoff(cutoff).setDoubleSided(true).setMetallicFactor(0).setRoughnessFactor(source.getRoughnessFactor());
    } else if (hash(image) !== textureHash || cutoff !== source.getAlphaCutoff()) throw new Error('Shrub LOD material mismatch.');
    const primitive = doc.createPrimitive().setMaterial(material);
    for (const semantic of ['POSITION', 'NORMAL', 'TEXCOORD_0']) {
      const accessor = p.getAttribute(semantic);
      if (!accessor) throw new Error('Missing shrub attribute ' + semantic);
      primitive.setAttribute(semantic, doc.createAccessor().setType(accessor.getType()).setArray(accessor.getArray().slice()).setBuffer(buffer));
    }
    primitive.setIndices(doc.createAccessor().setType('SCALAR').setArray(p.getIndices().getArray().slice()).setBuffer(buffer));
    const name = 'ez-shrub-lod' + index;
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(primitive)));
  }
  return io.writeBinary(doc);
}
