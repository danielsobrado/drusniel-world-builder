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
    if (lasting && generator.id === 'houses' && options?.independentTiers && levels.length === 2
        && levels.includes('near') && levels.includes('far')) {
      return await pairedTiers(generator, recipe, levels, options, ground, store, started, now);
    }
    const key = lasting ? await labCacheKey(generator, recipe, { levels, options, ground }) : null;
    const found = key && await store.read(key), read = now();
    if (found) return { meshes: found, hit: true, readMs: read - started, buildMs: 0, keep: async () => {} };
    const meshes = await generator.generate(recipe, { levels, options, ground }), buildMs = now() - read;
    return { meshes, hit: false, readMs: key ? read - started : 0, buildMs, keep: async () => { if (key) await store.write(key, meshes, buildMs).catch(() => {}); } };
  } catch (error) {
    throw asLabError(lab, error);
  }
}

/** One generation for cold pairs. Single-tier arrivals read exactly the same records. */
async function pairedTiers(generator, recipe, levels, options, ground, store, started, now) {
  const entries = await Promise.all(levels.map(async level => {
    const key = await labCacheKey(generator, recipe, { levels: [level], options, ground });
    const cached = await store.read(key);
    return { key, level, mesh: cached?.find(mesh => mesh.level === level) };
  }));
  const read = now(), missing = entries.filter(entry => !entry.mesh);
  if (missing.length) {
    const fresh = await generator.generate(recipe, { levels: missing.map(entry => entry.level), options, ground });
    for (const entry of missing) {
      const mesh = fresh.find(item => item.level === entry.level);
      if (!mesh) throw new Error('Incomplete house tiers');
      entry.mesh = mesh.level === 'near' ? { ...mesh, meta: { ...mesh.meta, houseLod: null } } : mesh;
    }
  }
  const buildMs = missing.length ? now() - read : 0;
  return {
    meshes: entries.map(entry => entry.mesh), hit: !missing.length, readMs: read - started, buildMs,
    keep: async () => {
      await Promise.allSettled(missing.map(async ({ key, mesh }) => store.write(key, [mesh], buildMs / missing.length)));
    },
  };
}
