import { crown } from '../../src/config/VisualFinish.js';
import { Document } from '@gltf-transform/core';
import { createLeafPixels, createProceduralBarkPixels, generateTree, LEAF_ALPHA_TEST } from '@drusniel/procedural-valleys';
import sharp from 'sharp';
import { linearToSrgb, srgbToLinear } from './surface-detail-math.mjs';

/** The lab's leaf pictures: lightness (neutral at half), a value for each leaf, wood, coverage. */
const NEUTRAL = 127.5;
/** The lab's own shares for its shade-to-light mix, twig darkness and bark gain (its exportGlb). */
const TONE = { base: 0.35, reach: 0.4 };
const TWIG_SHADE = 0.42;
const BARK_GAIN = 3.1;
const BARK_ROUGHNESS = 0.9;
const LEAF_ROUGHNESS = 0.8;

const clamp01 = value => Math.min(1, Math.max(0, value));
const mix = (a, b, t) => a.map((value, channel) => value + (b[channel] - value) * t);
const hexToLinear = hex => [1, 3, 5].map(at => srgbToLinear(Number.parseInt(hex.slice(at, at + 2), 16) / 255));
const toByte = value => Math.round(linearToSrgb(clamp01(value)) * 255);

/** One leaf in its summer or autumn colours: the leaves the lab numbers lowest turn first. */
export function leafPicture({ leaf, palette }, { size, turned }) {
  const pixels = createLeafPixels(leaf, size).levels[0], data = Buffer.alloc(pixels.length);
  const summer = [palette.shade, palette.light].map(hexToLinear), autumn = (palette.autumn ?? [palette.shade, palette.light]).map(hexToLinear);
  const twig = hexToLinear(palette.bark).map(value => value * TWIG_SHADE);
  for (let at = 0; at < pixels.length; at += 4) {
    const tone = pixels[at + 1] / 255, [shade, light] = tone < turned ? autumn : summer;
    const blade = mix(shade, light, clamp01(TONE.base + tone * TONE.reach)).map(value => value * pixels[at] / NEUTRAL);
    mix(blade, twig, pixels[at + 2] / 255).forEach((value, channel) => { data[at + channel] = toByte(value); });
    data[at + 3] = pixels[at + 3];
  }
  return { data, size };
}

export function barkPicture({ bark, palette }, { size }) {
  const { albedoHeight, resolution } = createProceduralBarkPixels({ profile: bark, resolution: size });
  const tint = hexToLinear(palette.bark), data = Buffer.alloc(albedoHeight.length);
  for (let at = 0; at < data.length; at += 4) {
    for (let channel = 0; channel < 3; channel += 1) data[at + channel] = toByte((albedoHeight[at + channel] / 255) ** 2 * tint[channel] * BARK_GAIN);
    data[at + 3] = 255;
  }
  return { data, size: resolution };
}

const png = ({ data, size }) => sharp(data, { raw: { width: size, height: size, channels: 4 } }).png().toBuffer();

/** Only what the game's own materials read: its canopy light, tint and wind take the place of the lab's. */
function addPart(document, buffer, node, name, mesh, material) {
  const accessor = (type, array) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const primitive = document.createPrimitive().setMaterial(material)
    .setIndices(accessor('SCALAR', mesh.indices))
    .setAttribute('POSITION', accessor('VEC3', mesh.positions))
    .setAttribute('NORMAL', accessor('VEC3', mesh.normals))
    .setAttribute('TEXCOORD_0', accessor('VEC2', mesh.uvs));
  node.addChild(document.createNode(name).setMesh(document.createMesh(name).addPrimitive(primitive)));
}

/** One species as a glTF document: a root to each tree, all sharing one bark and one leaf picture. */
export async function valleysTreeDocument(speciesId, { turned, shape, trees }, { level, maxTriangles, leafPixels, barkPixels, materials }) {
  const document = new Document(), buffer = document.createBuffer(), scene = document.createScene('Scene');
  const profile = process.argv.includes('--groves') ? { ...shape, massing: crown.mass } : shape;
  const grown = trees.map(({ name, ...recipe }) => ({ name, tree: generateTree({ species: speciesId, shape: profile, ...recipe }, [level]) }));
  const { species } = grown[0].tree;
  const texture = async (name, picture) => document.createTexture(name).setMimeType('image/png').setImage(await png(picture));
  const bark = document.createMaterial(materials.bark).setMetallicFactor(0).setRoughnessFactor(BARK_ROUGHNESS)
    .setBaseColorTexture(await texture(`${speciesId}-bark`, barkPicture(species, { size: barkPixels })));
  const leaves = document.createMaterial(materials.leaves).setMetallicFactor(0).setRoughnessFactor(LEAF_ROUGHNESS)
    .setAlphaMode('MASK').setAlphaCutoff(LEAF_ALPHA_TEST).setDoubleSided(true)
    .setBaseColorTexture(await texture(`${speciesId}-leaves`, leafPicture(species, { size: leafPixels, turned })));
  for (const { name, tree } of grown) {
    const [{ wood, foliage }] = tree.levels, triangles = (wood.indices.length + foliage.indices.length) / 3;
    if (triangles > maxTriangles) throw new Error(`${name} has ${triangles} triangles; config/valleys-trees.yaml allows ${maxTriangles}.`);
    const { min, max } = tree.metrics[0].foliage, [width, , depth] = max.map((value, axis) => value - min[axis]);
    if (Math.max(width, depth) > max[1]) throw new Error(`${name} is wider than it is high; choose another seed in config/valleys-trees.yaml.`);
    const root = document.createNode(name);
    addPart(document, buffer, root, `${name}-Bark`, wood, bark);
    addPart(document, buffer, root, `${name}-Leaves`, foliage, leaves);
    scene.addChild(root);
  }
  document.getRoot().setDefaultScene(scene);
  return document;
}
