import { frameUniform } from '../../../render/FrameUniforms.js';
import { SURFACE_KEYS } from './FoliageVisualParameters.js';

export const foliageVisualUniforms = Object.freeze(Object.fromEntries(
  SURFACE_KEYS.map(key => [key, frameUniform(1)]),
));

export function syncFoliageVisualUniforms(values) {
  for (const key of SURFACE_KEYS) foliageVisualUniforms[key].value = values?.[key] ?? 1;
}

export function foliageVisualUniformValues() {
  return Object.fromEntries(SURFACE_KEYS.map(key => [key, foliageVisualUniforms[key].value]));
}
