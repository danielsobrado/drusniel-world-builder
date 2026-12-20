// Deterministic hashing for the visual realism programme
// (docs/plans/visual-realism/01-contracts-2026-12-20.md, "Shared conventions").
// Never consumes placement RNG and never sees camera-relative coordinates.

const FNV_OFFSET = 2166136261;
const FNV_PRIME = 16777619;
const encoder = new TextEncoder();

/** FNV-1a over bytes, continuing from `h`. */
export function fnv1a32(bytes, h = FNV_OFFSET) {
  for (let i = 0; i < bytes.length; i += 1) h = Math.imul(h ^ bytes[i], FNV_PRIME) >>> 0;
  return h;
}

function lengthPrefixed(value, h) {
  const bytes = encoder.encode(String(value));
  const prefix = new Uint8Array(4);
  new DataView(prefix.buffer).setUint32(0, bytes.length, true);
  return fnv1a32(bytes, fnv1a32(prefix, h));
}

/** Raw 32-bit hash of [worldSeed, objectId, familyId, purpose, index]. */
export function realismHashBits(worldSeed, objectId, familyId, purpose, index) {
  if (!Number.isInteger(index)) throw new TypeError(`hash index must be an integer (got ${index})`);
  let h = FNV_OFFSET;
  for (const value of [worldSeed, objectId, familyId, purpose, index]) h = lengthPrefixed(value, h);
  return h;
}

/** Hash in [0, 1) as a double. Tiled textures pass the recipe ID as objectId and seed 1. */
export function realismHash(worldSeed, objectId, familyId, purpose, index) {
  return realismHashBits(worldSeed, objectId, familyId, purpose, index) / 4294967296;
}

/** GPU form: the upper 24 bits over 2^24, exact in float32. */
export function realismHashGpu(worldSeed, objectId, familyId, purpose, index) {
  return (realismHashBits(worldSeed, objectId, familyId, purpose, index) >>> 8) / 16777216;
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Order-independent eight-hex-digit digest of a plain JSON value. */
export function digestCanonical(value) {
  return fnv1a32(encoder.encode(canonical(value))).toString(16).padStart(8, '0');
}
