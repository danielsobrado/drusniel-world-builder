import { GENERATORS } from './generators.js';
import { LabError } from './LabError.js';
import { labCacheKey } from './labCacheKey.js';

async function generatorOf(lab, generators) {
  if (!Object.hasOwn(generators, lab)) throw new LabError('unknown_lab', lab, `No lab is called ${lab}.`);
  return generators[lab]();
}

const asLabError = (lab, error) => (error instanceof LabError ? error : new LabError('generation_failed', lab, error?.message ?? String(error), { cause: error }));

/**
 * One job from its input to its meshes: read from the store, or generated.
 *
 * @param {{ lab: string, input: unknown, levels: string[], options?: object, ground?: object }} job
 * @param {{ store?: ?{ read: (key: object) => Promise<?object[]>, write: (key: object, meshes: object[], generateMs: number) => Promise<unknown> }, generators?: object, now?: () => number }} [context]
 * @returns {Promise<{ meshes: object[], hit: boolean, readMs: number, buildMs: number, keep: () => Promise<void> }>}
 *   `keep` stores what was generated. Call it before the arrays are given away. It never fails: at worst the mesh is built again.
 */
export async function runLabJob({ lab, input, levels, options, ground }, { store = null, generators = GENERATORS, now = () => performance.now() } = {}) {
  try {
    const generator = await generatorOf(lab, generators), recipe = generator.normalize(input);
    const lasting = store && generator.keeps?.(recipe) !== false, started = now();
    const key = lasting ? await labCacheKey(generator, recipe, { levels, options, ground }) : null;
    const found = key && await store.read(key), read = now();
    if (found) return { meshes: found, hit: true, readMs: read - started, buildMs: 0, keep: async () => {} };
    const meshes = await generator.generate(recipe, { levels, options, ground }), buildMs = now() - read;
    return { meshes, hit: false, readMs: key ? read - started : 0, buildMs, keep: async () => { if (key) await store.write(key, meshes, buildMs).catch(() => {}); } };
  } catch (error) {
    throw asLabError(lab, error);
  }
}
