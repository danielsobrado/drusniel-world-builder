import yaml from 'js-yaml';
import { VEGETATION_RESPONSE_IDS, parseVegetationResponseSettings, vegetationResponseDigest } from '../../../src/editor/stylized/forest/vegetationResponseSettings.js';

/**
 * Release fixture for the frozen snapshot server only (QA_VEGETATION_RELEASE_IDS). Replaces
 * just the `enabled` and `features` lines of `stylizedSurface.vegetationResponse`; every
 * numeric control stays byte-identical, so the parsed hash matches the proposed production
 * configuration.
 */
export function parseVegetationReleaseIds(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('QA_VEGETATION_RELEASE_IDS must list V01..V09 effects.');
  const ids = value.split(',').map(id => id.trim());
  for (const id of ids) if (!VEGETATION_RESPONSE_IDS.includes(id)) throw new Error(`QA_VEGETATION_RELEASE_IDS has unknown effect ${JSON.stringify(id)}.`);
  if (new Set(ids).size !== ids.length) throw new Error('QA_VEGETATION_RELEASE_IDS repeats an effect.');
  return Object.freeze(VEGETATION_RESPONSE_IDS.filter(id => ids.includes(id)));
}

const ENABLED = /^( {4}enabled: )(true|false)(\r?)$/m;
const FEATURES = /^( {4}features: )\{[^}\n]*\}(\r?)$/m;

export function applyVegetationReleaseIds(source, ids) {
  const start = source.search(/^ {2}vegetationResponse:\r?$/m);
  if (start < 0 || source.slice(start + 1).search(/^ {2}vegetationResponse:\r?$/m) >= 0) {
    throw new Error('Frozen config needs one stylizedSurface.vegetationResponse block.');
  }
  const rest = source.slice(start);
  const header = rest.indexOf('\n') + 1;
  const end = rest.slice(header).search(/^ {0,2}\S/m);
  const block = end < 0 ? rest : rest.slice(0, header + end);
  if (!ENABLED.test(block) || !FEATURES.test(block)) throw new Error('Frozen vegetationResponse block needs one-line enabled and features settings.');
  const features = VEGETATION_RESPONSE_IDS.map(id => `${id}: ${ids.includes(id)}`).join(', ');
  const replaced = block.replace(ENABLED, '$1true$3').replace(FEATURES, `$1{${features}}$2`);
  const result = source.slice(0, start) + replaced + rest.slice(block.length);
  const parsed = parseVegetationResponseSettings(yaml.load(result).stylizedSurface?.vegetationResponse);
  if (!parsed.enabled || VEGETATION_RESPONSE_IDS.some(id => parsed.features[id] !== ids.includes(id))) {
    throw new Error('Vegetation release override did not resolve to the requested effects.');
  }
  return result;
}

/** Digest of the parsed block, to compare the release fixture with the proposed production settings. */
export function vegetationReleaseDigest(source) {
  return vegetationResponseDigest(parseVegetationResponseSettings(yaml.load(source).stylizedSurface?.vegetationResponse));
}
