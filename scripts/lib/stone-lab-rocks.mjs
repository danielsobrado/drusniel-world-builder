import { Document } from '@gltf-transform/core';
import { bakeRock } from '../../src/labs/rockPacks.js';

const spanOf = (positions, axis) => {
  let least = Infinity, most = -Infinity;
  for (let at = axis; at < positions.length; at += 3) { least = Math.min(least, positions[at]); most = Math.max(most, positions[at]); }
  return { least, most, size: most - least };
};

/** One grey per vertex around the mean `tone`: the lab's own lighter and darker places, joints in their shadow. */
function shadesOf({ tones, cavities }, { tone, cavity }) {
  let mean = 0;
  for (const value of tones) mean += value / tones.length;
  const colors = new Float32Array(tones.length * 3);
  tones.forEach((value, vertex) => colors.fill(Math.min(1, Math.max(0, value / mean * tone * (1 - cavities[vertex] * cavity))), vertex * 3, vertex * 3 + 3));
  return colors;
}

/** One kind of rock as a glTF document: for each rock a node near the player and one far away, standing on the ground. */
export async function stoneLabDocument(kind, rocks, { preset, levels, farSuffix, maxTriangles, maxHeightRatio, material: materialName, look }) {
  const document = new Document(), buffer = document.createBuffer(), scene = document.createScene('Scene');
  const material = document.createMaterial(materialName).setMetallicFactor(0).setRoughnessFactor(1);
  const accessor = (type, array) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  for (const { name, archetype, seed, width } of rocks) {
    const baked = await bakeRock({ preset, archetype, seed });
    const [x, y, z] = [0, 1, 2].map((axis) => spanOf(baked[levels.near].positions, axis));
    const scale = width / Math.max(x.size, z.size), ratio = y.size / Math.sqrt(x.size * z.size);
    if (ratio > maxHeightRatio) throw new Error(`${name} is ${ratio.toFixed(2)} times as high as it is wide; choose another seed in config/stone-lab-rocks.yaml.`);
    const origin = [(x.least + x.most) / 2, y.least, (z.least + z.most) / 2];
    for (const [distance, at, suffix] of [['near', levels.near, ''], ['far', levels.far, farSuffix]]) {
      const level = baked[at], triangles = level?.index.length / 3;
      if (!(triangles <= maxTriangles[distance])) throw new Error(`${name} has ${triangles} triangles ${distance}; config/stone-lab-rocks.yaml allows ${maxTriangles[distance]}.`);
      const primitive = document.createPrimitive().setMaterial(material)
        .setIndices(accessor('SCALAR', new Uint16Array(level.index)))
        .setAttribute('POSITION', accessor('VEC3', Float32Array.from(level.positions, (value, axis) => (value - origin[axis % 3]) * scale)))
        .setAttribute('NORMAL', accessor('VEC3', level.normals))
        .setAttribute('COLOR_0', accessor('VEC3', shadesOf(level, look)));
      scene.addChild(document.createNode(name + suffix).setMesh(document.createMesh(name + suffix).addPrimitive(primitive)));
    }
  }
  document.getRoot().setDefaultScene(scene);
  return document;
}
