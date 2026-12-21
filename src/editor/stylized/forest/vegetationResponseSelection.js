import { VEGETATION_RESPONSE_IDS, vegetationResponseDigest } from './vegetationResponseSettings.js';

/**
 * QA selector `vegetationResponse=off|V01…V09|p0|all`, or a `+`-joined set such as `V02+V03`
 * (for leave-one-out perf bisects), resolved once before any material is
 * built. Pure: the caller decides whether the page may override (dev QA entry points only).
 * A data dependency enables the provider, never another visual effect.
 */
export const VEGETATION_RESPONSE_SELECTIONS = Object.freeze(['off', ...VEGETATION_RESPONSE_IDS, 'p0', 'all']);

const P0 = Object.freeze(['V01', 'V02', 'V03']);

/**
 * Data providers and the effects that read them. The canopy colour field is the WSC
 * companion texture: RGB for V01's fill, alpha for V02's direct-sun permission.
 */
export const VEGETATION_RESPONSE_PROVIDERS = Object.freeze({
  canopyColourField: Object.freeze(['V01', 'V02']),
  sunPermission: Object.freeze(['V02']),
});

/** @returns {null | {mode: string, ids: readonly string[]}} null when nothing was requested. */
export function parseVegetationResponseSelection(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.includes('+')) {
    const parts = value.split('+');
    if (parts.some(id => !VEGETATION_RESPONSE_IDS.includes(id)) || new Set(parts).size !== parts.length) {
      throw new Error(`Invalid vegetationResponse set ${JSON.stringify(value)}: join distinct ids from ${VEGETATION_RESPONSE_IDS.join('|')} with +.`);
    }
    const ids = VEGETATION_RESPONSE_IDS.filter(id => parts.includes(id));
    return Object.freeze({ mode: ids.join('+'), ids: Object.freeze(ids) });
  }
  if (typeof value !== 'string' || !VEGETATION_RESPONSE_SELECTIONS.includes(value)) {
    throw new Error(`Invalid vegetationResponse selection ${JSON.stringify(value)}: expected one of ${VEGETATION_RESPONSE_SELECTIONS.join('|')}.`);
  }
  const ids = value === 'off' ? [] : value === 'p0' ? P0 : value === 'all' ? VEGETATION_RESPONSE_IDS : [value];
  return Object.freeze({ mode: value, ids: Object.freeze([...ids]) });
}

const flagsFor = ids => Object.freeze(Object.fromEntries(VEGETATION_RESPONSE_IDS.map(id => [id, ids.includes(id)])));

/**
 * @param {ReturnType<import('./vegetationResponseSettings.js').parseVegetationResponseSettings>} settings
 * @param {null | ReturnType<typeof parseVegetationResponseSelection>} selection
 * @param {{rejected?: string | null}} [context] a selector the page asked for but may not use
 */
export function resolveVegetationResponse(settings, selection, { rejected = null } = {}) {
  const configured = VEGETATION_RESPONSE_IDS.filter(id => settings.enabled && settings.features[id]);
  const effectiveIds = selection ? selection.ids : configured;
  const effects = flagsFor(effectiveIds);
  const providers = Object.freeze(Object.fromEntries(Object.entries(VEGETATION_RESPONSE_PROVIDERS)
    .map(([name, readers]) => [name, readers.some(id => effects[id])])));
  const active = effectiveIds.length > 0;
  return Object.freeze({
    requested: selection?.mode ?? null,
    source: selection ? 'qa-selector' : 'config',
    effects,
    providers,
    defaults: flagsFor(configured),
    digest: vegetationResponseDigest(settings),
    activePath: active ? 'vegetation-response' : 'legacy',
    fallbackReason: rejected ? `selector ${rejected} ignored outside QA entry points`
      : active ? null : selection ? 'selector off' : settings.enabled ? 'no feature enabled' : 'disabled in config',
  });
}
