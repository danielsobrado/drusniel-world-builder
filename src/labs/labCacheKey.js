import { CACHE_DOMAINS, CACHE_SCHEMA, createDerivedCacheKey } from '../cache/DerivedCacheKey.js';

/**
 * Names a finished mesh by all it follows from. The recipe is the normalized one, so two inputs that build the same
 * thing share a record, and the version is that of the generating code, so a release that leaves it alone costs nothing.
 */
export function labCacheKey(generator, recipe, { levels, options = {}, ground = null }) {
  return createDerivedCacheKey({
    domain: CACHE_DOMAINS.LAB_MESH, schema: CACHE_SCHEMA.LAB_MESH,
    lab: generator.id, generator: generator.generatorVersion,
    recipe, levels, options, ground: ground ?? 'flat',
  });
}
