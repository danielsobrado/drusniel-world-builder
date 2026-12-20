import { craft } from '../../../../craft/settings.generated.js';
import { sha256Hex, hexToBytes } from '../../../../../cache/DerivedCacheKey.js';
import { encodeDerivedRecord, decodeDerivedRecord } from '../../../../../cache/DerivedCacheRecord.js';

const TYPES = [Float32Array, Uint32Array, Uint16Array, Uint8Array, Uint8ClampedArray];
const SCHEMA = 12;
const TYPE = 5;

export async function propDigest(pack) {
  const keys = [];
  for (const [name, prop] of pack?.props ?? []) {
    const fields = [];
    for (const [field, value] of Object.entries(prop)) {
      fields.push([field, ArrayBuffer.isView(value)
        ? [value.constructor.name, await sha256Hex(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))]
        : value]);
    }
    keys.push([name, fields]);
  }
  return sha256Hex(JSON.stringify(keys));
}

export function bakeDigest({ building, lighting, recipe, limits, lightOnly }, props) {
  return sha256Hex(JSON.stringify([SCHEMA, craft, props, building, lighting, recipe, limits, lightOnly]));
}

/** A small manifest followed by exact typed array bytes. Keep worker transfers independently owned. */
export async function encodeBake(key, value) {
  const blocks = [];
  const manifest = JSON.stringify(value, (_, field) => {
    if (!ArrayBuffer.isView(field)) return field;
    const type = TYPES.indexOf(field.constructor);
    if (type < 0) throw new Error('Unsupported room buffer');
    blocks.push(new Uint8Array(field.buffer, field.byteOffset, field.byteLength));
    return { type, length: field.length };
  });
  const header = new TextEncoder().encode(manifest);
  const payload = new Uint8Array(4 + header.length + blocks.reduce((sum, block) => sum + block.length, 0));
  new DataView(payload.buffer).setUint32(0, header.length, true);
  payload.set(header, 4);
  let offset = header.length + 4;
  for (const block of blocks) {
    payload.set(block, offset);
    offset += block.length;
  }
  return encodeDerivedRecord({ artifactType: TYPE, generatorSchema: SCHEMA, recipeHashBytes: hexToBytes(key), payload });
}

export async function decodeBake(key, bytes) {
  const { payload } = await decodeDerivedRecord(bytes, {
    expectedArtifactType: TYPE, expectedSchema: SCHEMA, expectedRecipeHashBytes: hexToBytes(key),
  });
  let offset = 4 + new DataView(payload.buffer, payload.byteOffset, payload.byteLength).getUint32(0, true);
  const manifest = new TextDecoder().decode(payload.subarray(4, offset));
  const result = JSON.parse(manifest, (_, field) => {
    if (!field || !Object.hasOwn(field, 'type')) return field;
    const Type = TYPES[field.type];
    const start = offset;
    offset += Type.BYTES_PER_ELEMENT * field.length;
    if (!Number.isSafeInteger(offset) || offset < start || offset > payload.length) throw new Error('Invalid room buffer');
    return new Type(payload.slice(start, offset).buffer);
  });
  if (offset !== payload.length || !Array.isArray(result.groups) || !Array.isArray(result.channels)) {
    throw new Error('Invalid room record');
  }
  return result;
}
