import { LakeBodies } from './LakeBodies.js';

/**
 * Tells a base generator where its source's lakes lie. Has to come before anything samples a
 * height or asks for a town: heights plan towns, and towns have to stand clear of the lakes.
 *
 * @param {object} generator
 * @param {object} config the resolved water domain
 * @returns {LakeBodies | null}
 */
export function learnLakes(generator, config) {
  if (generator.lakeBodies !== undefined) return generator.lakeBodies;
  const lakeBodies = generator.source?.lakes?.length && typeof generator.lakeSurfaceHeight === 'function'
    ? new LakeBodies({ source: generator.source, resolveLevel: generator.lakeSurfaceHeight.bind(generator), config })
    : null;
  Object.defineProperty(generator, 'lakeBodies', { value: lakeBodies });
  return lakeBodies;
}
