/**
 * `stylizedSurface.surfaceCharacter`: how far neighbouring trunks, plants and
 * buildings differ in what has grown and settled on them. It scales the masks
 * each surface already has; it never adds a second moss or snow coverage.
 * `enabled: false` compiles the materials as they were before it.
 *
 * It is not under `trees`, because every `trees.*` key belongs to the impostor
 * signature and would drop the baked atlases.
 */
export const SURFACE_CHARACTER_DEFAULTS = Object.freeze({
  enabled: true,
  /** How far a plant's amounts reach from its biome's: 0 all alike, 1 from bare to double. */
  spread: 0.9,
  /** How dense a trunk's moss grows at its lushest, 0..1; most trees stay below it. */
  barkMoss: 0.92,
  /** Crusty pale patches on a trunk's drier side, 0..1. */
  lichen: 0.45,
  /** Yellowed and browned leaves on shrubs and ground plants, 0..1. */
  dryLeaves: 0.4,
  /** Small dark spots on their leaves, 0..1; 0 compiles without their texture tap. */
  blemishes: 0.3,
  /** Moss on their woody stems, 0..1. */
  stemMoss: 0.45,
  buildings: Object.freeze({ enabled: true, spread: 0.7 }),
});

const PATH = 'stylizedSurface.surfaceCharacter';
const UNIT_FIELDS = Object.freeze(['spread', 'barkMoss', 'lichen', 'dryLeaves', 'blemishes', 'stemMoss']);

function record(value, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${path} must be an object.`);
  return value;
}

function check(values, defaults, units, path) {
  for (const key of Object.keys(values)) if (!Object.hasOwn(defaults, key)) throw new RangeError(`${path}.${key} is not a known setting.`);
  if (typeof values.enabled !== 'boolean') throw new TypeError(`${path}.enabled must be a boolean.`);
  for (const field of units) {
    if (!Number.isFinite(values[field]) || values[field] < 0 || values[field] > 1) {
      throw new RangeError(`${path}.${field} must be within [0, 1].`);
    }
  }
  return Object.freeze(values);
}

export function resolveSurfaceCharacter(source = {}) {
  record(source, PATH);
  const { buildings: defaults } = SURFACE_CHARACTER_DEFAULTS;
  const buildings = check({ ...defaults, ...record(source.buildings ?? {}, `${PATH}.buildings`) },
    defaults, ['spread'], `${PATH}.buildings`);
  return check({ ...SURFACE_CHARACTER_DEFAULTS, ...source, buildings }, SURFACE_CHARACTER_DEFAULTS, UNIT_FIELDS, PATH);
}

let registered = resolveSurfaceCharacter();

/** Called once by the config loader; materials and instances built afterwards read it. */
export function registerSurfaceCharacter(settings) {
  registered = settings;
}

export function surfaceCharacter() {
  return registered;
}
