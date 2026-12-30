import { town } from '../config/VisualFinish.js';
import { GENERATOR_VERSION, generateHouseLevels, normalizeHouseRecipe } from '@drusniel/procedural-house';
import { LabError } from './LabError.js';
import { createLabMesh } from './labMesh.js';

/** A dressing has to be named: without one the library lays corners of its own, which our towns do not have. */
const PLAIN_DRESSING = 'timber';
const OPEN_SKY = 255;

const attribute = (array, itemSize) => ({ array, itemSize, normalized: false });

/** Vertex data as the town's materials read it. What only the library's own materials use stays behind. */
function partOf({ slot, positions, normals, uvs, colors, occlusion, indices, relief }, tagged) {
  return {
    slot,
    attributes: {
      position: attribute(positions, 3), normal: attribute(normals, 3), uv: attribute(uvs ?? new Float32Array(positions.length / 3 * 2), 2),
      ...(tagged.has(slot) ? {
        houseRelief: attribute(new Float32Array(positions.length / 3).fill(Number(relief === (slot === 'roof' ? 'tiles' : 'logs'))), 1),
      } : {}),
      ...(colors ? { color: attribute(colors, 3) } : {}),
      bakedAo: attribute(Float32Array.from(occlusion, (value) => value / OPEN_SKY), 1),
    },
    index: indices,
  };
}

function join(arrays) {
  const joined = new arrays[0].constructor(arrays.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const array of arrays) { joined.set(array, at); at += array.length; }
  return joined;
}

/** Several parts of one material as one, because each part is a draw. */
function joinParts(parts) {
  if (parts.length === 1) return parts[0];
  const [{ slot, attributes }] = parts;
  const index = new Uint32Array(parts.reduce((sum, part) => sum + part.index.length, 0));
  let at = 0, vertices = 0;
  for (const part of parts) {
    for (const vertex of part.index) index[at++] = vertex + vertices;
    vertices += part.attributes.position.array.length / 3;
  }
  return { slot, index, attributes: Object.fromEntries(Object.entries(attributes).map(([name, { itemSize }]) =>
    [name, attribute(join(parts.map((part) => part.attributes[name].array)), itemSize)])) };
}

function partsOf(mesh) {
  const drawn = new Map();
  const tagged = new Set(mesh.parts.filter(part => part.relief && (part.slot === 'roof' || part.slot === 'wood')).map(part => part.slot));
  for (const source of mesh.parts) {
    const part = partOf(source, tagged);
    const material = `${part.slot} ${Object.keys(part.attributes)}`;
    drawn.set(material, [...(drawn.get(material) ?? []), part]);
  }
  return [...drawn.values()].map(joinParts);
}

/**
 * The houses of the towns, from the House Lab. Our `far` starts at 84 m, where the library's own would already have lost
 * its window frames, so it takes the middle one.
 *
 * @type {import('./contract.d.ts').LabGenerator<object, object>}
 */
export const houses = Object.freeze({
  id: 'houses',
  generatorVersion: `${GENERATOR_VERSION}:relief1:${town.maxStreetTriangles}:${town.controlDetail}`,
  tiers: Object.freeze({ near: 'street', middle: 'middle', far: 'middle' }),

  /** @param {object} recipe a finished one (`buildingRecipe`) */
  normalize(recipe) {
    if (recipe?.archetype !== 'house') throw new LabError('invalid_recipe', 'houses', `The House Lab builds no ${recipe?.archetype} for towns.`);
    try {
      return normalizeHouseRecipe({ ...recipe, dressing: recipe.dressing ?? PLAIN_DRESSING });
    } catch (error) {
      throw new LabError('invalid_recipe', 'houses', error.message, { cause: error });
    }
  },

  generate(recipe, { levels }) {
    const wanted = new Map();
    for (const level of levels) if (!wanted.has(this.tiers[level])) wanted.set(this.tiers[level], level);
    let built = generateHouseLevels(recipe, [...wanted.keys()]);
    const street = built.find(mesh => mesh.level === 'street');
    if (recipe.detail > town.controlDetail && street?.stats.triangles > town.maxStreetTriangles) {
      built = generateHouseLevels({ ...recipe, detail: town.controlDetail }, [...wanted.keys()]);
    }
    const meshes = [...wanted.values()].map((level, index) => createLabMesh(level, partsOf(built[index])));
    const near = meshes.find(({ level }) => level === 'near'), far = meshes.find(({ level }) => level !== 'near');
    const houseLod = near && far ? { accepted: true, nearTriangles: near.triangles, farTriangles: far.triangles } : null;
    return meshes.map((mesh) => (mesh === near ? { ...mesh, meta: { archetype: recipe.archetype, houseLod } } : mesh));
  },
});
