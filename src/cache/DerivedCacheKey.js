import { CacheValidationError } from './DerivedCacheErrors.js';

export const CACHE_DOMAINS = Object.freeze({
  TERRAIN_PAGE: 'drusniel.terrain-page',
  VEGETATION: 'drusniel.vegetation',
  SETTLEMENT: 'drusniel.settlement',
  HLOD_CLUSTER: 'drusniel.hlod-cluster',
  LAB_MESH: 'drusniel.lab-mesh',
});

export const CACHE_SCHEMA = Object.freeze({
  TERRAIN_PAGE: 4,
  VEGETATION: 1,
  SETTLEMENT: 1,
  HLOD_CLUSTER: 1,
  LAB_MESH: 1,
});

export const ARTIFACT_TYPE = Object.freeze({
  TERRAIN_PAGE: 1,
  VEGETATION: 2,
  SETTLEMENT: 3,
  HLOD_CLUSTER: 4,
  LAB_MESH: 5,
});

const textEncoder = new TextEncoder();
const floatScratch = new ArrayBuffer(8);
const floatView = new DataView(floatScratch);

function encodeFloat64Hex(value) {
  if (!Number.isFinite(value)) {
    throw new CacheValidationError('Derived cache recipe cannot contain non-finite numbers.');
  }
  // Normalize -0 to +0 so canonical keys never diverge on signed zero.
  const normalized = Object.is(value, -0) ? 0 : value;
  if (Number.isSafeInteger(normalized)) {
    return normalized;
  }
  floatView.setFloat64(0, normalized, false);
  const hi = floatView.getUint32(0, false).toString(16).padStart(8, '0');
  const lo = floatView.getUint32(4, false).toString(16).padStart(8, '0');
  return `f64:${hi}${lo}`;
}

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    throw new CacheValidationError('Expected an even-length hexadecimal digest string.');
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Deterministically canonicalizes a recipe value for hashing:
 * - Object keys sorted lexicographically (UTF-16 code unit order, locale-independent)
 * - Undefined object properties omitted
 * - Safe integers kept exact; non-integer finite floats encoded as IEEE-754 f64 hex
 * - Typed arrays encoded with constructor name + byte length + base64/hex digest-safe bytes
 * - Map/Set sorted deterministically
 */
export function canonicalizeRecipeValue(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number') {
    return encodeFloat64Hex(value);
  }
  if (typeof value === 'bigint') {
    return `bigint:${value.toString(10)}`;
  }
  if (ArrayBuffer.isView(value)) {
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return {
      __typed: value.constructor.name,
      bytes: bytesToHex(bytes),
    };
  }
  if (value instanceof ArrayBuffer) {
    return {
      __typed: 'ArrayBuffer',
      bytes: bytesToHex(new Uint8Array(value)),
    };
  }
  if (value instanceof Map) {
    const entries = [...value.entries()]
      .map(([k, v]) => [canonicalizeRecipeValue(k), canonicalizeRecipeValue(v)])
      .sort(([a], [b]) => {
        const sa = JSON.stringify(a);
        const sb = JSON.stringify(b);
        return sa < sb ? -1 : sa > sb ? 1 : 0;
      });
    return { __map: entries };
  }
  if (value instanceof Set) {
    const items = [...value]
      .map((item) => canonicalizeRecipeValue(item))
      .sort((a, b) => {
        const sa = JSON.stringify(a);
        const sb = JSON.stringify(b);
        return sa < sb ? -1 : sa > sb ? 1 : 0;
      });
    return { __set: items };
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeRecipeValue(item));
  }
  if (isPlainObject(value)) {
    const sorted = {};
    const keys = Object.keys(value).sort();
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      if (value[k] === undefined) continue;
      sorted[k] = canonicalizeRecipeValue(value[k]);
    }
    return sorted;
  }
  throw new CacheValidationError(`Unsupported recipe value type: ${typeof value}`);
}

export function serializeCanonicalRecipe(recipe) {
  return JSON.stringify(canonicalizeRecipeValue(recipe));
}

export async function sha256Bytes(data) {
  const bytes = data instanceof Uint8Array
    ? data
    : data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : textEncoder.encode(String(data));
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new CacheValidationError('Web Crypto SHA-256 is unavailable in this runtime.');
  }
  const digest = await subtle.digest('SHA-256', bytes);
  return new Uint8Array(digest);
}

export async function sha256Hex(data) {
  return bytesToHex(await sha256Bytes(data));
}

export async function createDerivedCacheKey(recipe) {
  if (!recipe || typeof recipe !== 'object') {
    throw new CacheValidationError('Derived cache recipe must be an object.');
  }
  const { domain, schema } = recipe;
  if (typeof domain !== 'string' || domain.length === 0) {
    throw new CacheValidationError('Derived cache recipe requires a non-empty string domain.');
  }
  if (!Number.isSafeInteger(schema) || schema < 1) {
    throw new CacheValidationError('Derived cache recipe requires a positive integer schema.');
  }
  const canonical = serializeCanonicalRecipe(recipe);
  const hashBytes = await sha256Bytes(canonical);
  const hashHex = bytesToHex(hashBytes);
  return Object.freeze({
    id: `ddc/${domain}/v${schema}/${hashHex}`,
    domain,
    type: domain,
    schema,
    hashHex,
    hashBytes,
  });
}

export function bytesEqual(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.byteLength !== b.byteLength) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.byteLength; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}
