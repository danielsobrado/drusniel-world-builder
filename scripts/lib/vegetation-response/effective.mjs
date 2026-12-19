import { VEGETATION_RESPONSE_IDS } from '../../../src/editor/stylized/forest/vegetationResponseSettings.js';
import { parseVegetationResponseSelection, VEGETATION_RESPONSE_PROVIDERS } from '../../../src/editor/stylized/forest/vegetationResponseSelection.js';

/** The frozen BASE may predate the selector. Every candidate must prove what actually ran. */
export function effectiveArmProblem(state, { server, arm }, releaseIds = []) {
  if (server === 'base' && state == null) return null;
  if (!state || state.requested !== arm || state.override !== false) return 'missing or unexpected vegetation selection';
  const ids = server === 'release' ? releaseIds : parseVegetationResponseSelection(arm)?.ids ?? [];
  if (server === 'release' && !ids.length) return 'missing release effects';
  if (state.source !== (arm ? 'qa-selector' : 'config')
    || state.activePath !== (ids.length ? 'vegetation-response' : 'legacy')) return 'wrong vegetation path';
  for (const id of VEGETATION_RESPONSE_IDS) {
    if (state.effects?.[id] !== ids.includes(id)) return `wrong effective flag ${id}`;
    if (server === 'release' && state.defaults?.[id] !== ids.includes(id)) return `wrong release default ${id}`;
    if (ids.includes(id) && !(Array.isArray(state.consumers?.[id]) && state.consumers[id].length)) return `no consumer for ${id}`;
  }
  for (const [provider, readers] of Object.entries(VEGETATION_RESPONSE_PROVIDERS)) {
    if (state.providers?.[provider] !== readers.some(id => ids.includes(id))) return `wrong provider ${provider}`;
  }
  return null;
}
