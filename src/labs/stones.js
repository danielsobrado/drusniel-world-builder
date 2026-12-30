import { STONE_ARCHETYPE_IDS, generateStone } from '@drusniel/procedural-stone';
import { LabError } from './LabError.js';
import { createLabMesh } from './labMesh.js';

const attribute = (array, itemSize) => ({ array, itemSize, normalized: false });

/**
 * Loose stones from the Stone Lab, on the lab's own unit scale. Beside shape they carry what their colour follows
 * from: `tone`, `cavity` and `moss`, one number a vertex.
 *
 * @type {import('./contract.d.ts').LabGenerator<{ archetype: string, seed: number }, { archetype: string, seed: number }>}
 */
export const stones = Object.freeze({
  id: 'stones',
  /** The pinned commit, until the library names its generators itself. */
  generatorVersion: '94a51a327c38e497caedf086b9547c4db57f7805',
  // 136 to 250 triangles: one level serves every distance.
  tiers: Object.freeze({ near: 0, middle: 0, far: 0 }),
  normalize({ archetype, seed } = {}) {
    if (!STONE_ARCHETYPE_IDS.includes(archetype)) throw new LabError('invalid_recipe', 'stones', `Unknown stone archetype: ${archetype}.`);
    if (!Number.isInteger(seed)) throw new LabError('invalid_recipe', 'stones', 'A stone needs a whole number as its seed.');
    return { archetype, seed: seed >>> 0 };
  },
  generate(recipe) {
    const { mesh } = generateStone(recipe);
    return [createLabMesh('near', [{
      slot: 'stone',
      attributes: {
        position: attribute(mesh.positions, 3),
        normal: attribute(mesh.normals, 3),
        tone: attribute(mesh.tones, 1),
        cavity: attribute(mesh.cavities, 1),
        moss: attribute(mesh.mosses, 1),
      },
      index: mesh.indices,
    }])];
  },
});
