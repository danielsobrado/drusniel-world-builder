import { Vector3 } from 'three';
import { frameUniform as uniform } from '../../../render/FrameUniforms.js';
import {
  DEFAULT_VEGETATION_RESPONSE_SETTINGS,
  VEGETATION_RESPONSE_GROUPS,
  VEGETATION_RESPONSE_IDS,
  parseVegetationResponseSettings,
} from './vegetationResponseSettings.js';
import { parseVegetationResponseSelection, resolveVegetationResponse } from './vegetationResponseSelection.js';
import { releaseWscCanopyTexture } from '../worldSurfaceContext/WscCanopyCompanion.js';

/**
 * Runtime owner of the vegetation response (plan V00). Structural flags are resolved once,
 * before material construction, and only the selected graph is built; weather, distance and
 * species never change a program key. Numeric controls become frame uniforms on first use
 * by a graph, so a disabled effect creates no binding. A lab override is absolute and wins
 * until cleared, as with foliageCalibration.js.
 */
let configured = DEFAULT_VEGETATION_RESPONSE_SETTINGS;
let resolution = resolveVegetationResponse(configured, null);
let labOverride = null;
const uniforms = new Map();
const consumers = new Map();

const valueAt = (settings, key) => {
  const [group, name] = key.split('.');
  return settings[group]?.[name];
};

function publish() {
  for (const [key, node] of uniforms) {
    const value = valueAt(labOverride ?? configured, key);
    if (Array.isArray(value)) node.value.set(...value);
    else node.value = value;
  }
}

/** QA pages may pick an arm; anything else uses the configuration. */
export function vegetationResponseSelectorFromLocation(location = globalThis.location, dev = Boolean(import.meta.env?.DEV)) {
  const params = new URLSearchParams(location?.search ?? '');
  const requested = params.get('vegetationResponse');
  if (requested === null) return { selection: null, rejected: null };
  const qaEntry = params.get('qaVisual') === '1' || params.get('qaEnvironmentLooks') === '1'
    || params.get('vegetationLodQa') === '1' || Boolean(params.get('qa'));
  const selection = parseVegetationResponseSelection(requested);
  return dev && qaEntry ? { selection, rejected: null } : { selection: null, rejected: requested };
}

/**
 * Once at startup, before any vegetation material: validates the block (throws with the YAML
 * path), applies the QA selector and logs the effective arm.
 */
export function configureVegetationResponse(source, { selector = vegetationResponseSelectorFromLocation(), log = console } = {}) {
  configured = parseVegetationResponseSettings(source);
  resolution = resolveVegetationResponse(configured, selector.selection, { rejected: selector.rejected });
  labOverride = null;
  consumers.clear();
  // A world that no longer reads the canopy field frees its texture (V01/V02).
  if (!resolution.providers.canopyColourField) releaseWscCanopyTexture();
  publish();
  if (resolution.source === 'qa-selector' || resolution.fallbackReason?.startsWith('selector')) {
    log?.info?.(`[vegetationResponse] ${resolution.requested ?? 'config'} → ${resolution.activePath}`, resolution);
  }
  return resolution;
}

/** Structural flag for graph construction. */
export function vegetationResponseEnabled(id) {
  if (!VEGETATION_RESPONSE_IDS.includes(id)) throw new Error(`Unknown vegetation response effect ${id}.`);
  return resolution.effects[id];
}

export function vegetationResponseProvider(name) {
  if (!Object.hasOwn(resolution.providers, name)) throw new Error(`Unknown vegetation response provider ${name}.`);
  return resolution.providers[name];
}

/** Configured (or lab) values for CPU-side consumers. */
export function vegetationResponseSettings() {
  return labOverride ?? configured;
}

/** One shared frame uniform per control, e.g. `sky.share` or `normals.near` (vec3). */
export function vegetationResponseUniform(key) {
  let node = uniforms.get(key);
  if (node) return node;
  const value = valueAt(labOverride ?? configured, key);
  if (value === undefined || !VEGETATION_RESPONSE_GROUPS.includes(key.split('.')[0])) throw new Error(`Unknown vegetation response control ${key}.`);
  node = Array.isArray(value) ? uniform(new Vector3(...value)) : uniform(value);
  uniforms.set(key, node);
  return node;
}

/** QA-only absolute values over the configuration (validated as a whole); null restores it. */
export function setVegetationResponseOverride(values = null) {
  if (values === null) labOverride = null;
  else {
    const merged = {};
    for (const group of VEGETATION_RESPONSE_GROUPS) merged[group] = { ...configured[group], ...(values[group] ?? {}) };
    for (const key of Object.keys(values)) {
      if (!VEGETATION_RESPONSE_GROUPS.includes(key)) throw new Error(`Invalid vegetation response override: ${key} is not a numeric group.`);
    }
    labOverride = parseVegetationResponseSettings({ enabled: configured.enabled, features: configured.features, ...merged }, 'vegetation response override');
  }
  publish();
}

/** A graph that read an effect's data records itself, so QA can prove a live consumer. */
export function markVegetationResponseConsumer(id, family) {
  if (!vegetationResponseEnabled(id)) throw new Error(`Vegetation response ${id} consumed by ${family} while disabled.`);
  if (!consumers.has(id)) consumers.set(id, new Set());
  consumers.get(id).add(family);
}

export function vegetationResponseState() {
  return {
    ...resolution,
    override: labOverride !== null,
    uniforms: [...uniforms.keys()].sort(),
    consumers: Object.fromEntries([...consumers].map(([id, families]) => [id, [...families].sort()])),
  };
}
