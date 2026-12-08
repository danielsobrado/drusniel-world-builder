import { ARTIFACT_TYPE } from './DerivedCacheKey.js';
import { CacheCorruptionError, CacheValidationError } from './DerivedCacheErrors.js';
import { validDistrictRanges } from '../editor/world/settlements/view/SettlementDistrictLod.js';

const PAYLOAD_MAGIC = 0x534b5931; // "SKY1"
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const TYPED_ARRAY_CTORS = Object.freeze({
  Uint16Array,
  Uint32Array,
  Float32Array,
});

function align8(offset) {
  return Math.ceil(offset / 8) * 8;
}

function arrayTypeName(value) {
  if (value instanceof Uint16Array) return 'Uint16Array';
  if (value instanceof Uint32Array) return 'Uint32Array';
  if (value instanceof Float32Array) return 'Float32Array';
  return null;
}

function assertFiniteFloats(array, label) {
  for (let i = 0; i < array.length; i += 1) {
    if (!Number.isFinite(array[i])) {
      throw new CacheCorruptionError(`Settlement skyline ${label} contains non-finite float at index ${i}.`);
    }
  }
}

function validSphere(sphere) {
  return Boolean(
    sphere
    && Array.isArray(sphere.center)
    && sphere.center.length === 3
    && sphere.center.every(Number.isFinite)
    && Number.isFinite(sphere.radius)
    && sphere.radius >= 0,
  );
}

function validAabb(aabb) {
  if (!aabb) return true;
  return ['minX', 'maxX', 'minY', 'maxY', 'minZ', 'maxZ'].every(
    k => Number.isFinite(aabb[k]),
  );
}

export function estimateSettlementSkylineBytes(record) {
  const skyline = record?.skyline ?? record;
  if (!skyline || typeof skyline !== 'object') return 0;
  const geomBytes = (skyline.positions?.byteLength ?? 0)
    + (skyline.normals?.byteLength ?? 0)
    + (skyline.colors?.byteLength ?? 0)
    + (skyline.indices?.byteLength ?? 0);
  const planEstimate = record?.plan ? (record.plan.buildings?.length ?? 0) * 320 + 2048 : 0;
  return geomBytes + planEstimate + 512;
}

/**
 * Compact binary serializer/validator for `CACHE_DOMAINS.SETTLEMENT` (`drusniel.settlement`).
 * Accepts either `{ settlementId, plan, skyline }` (complete worker settlement artifact)
 * or a standalone `skyline` buffer bundle.
 */
export const SettlementSkylineCodec = Object.freeze({
  artifactType: ARTIFACT_TYPE.SETTLEMENT,
  estimateBytes: estimateSettlementSkylineBytes,

  encode(record) {
    const hasEnvelope = Boolean(record && typeof record === 'object' && record.skyline);
    const skyline = hasEnvelope ? record.skyline : record;
    if (!skyline || typeof skyline !== 'object') {
      throw new CacheValidationError('Cannot encode empty settlement skyline record.');
    }
    if (!(skyline.positions instanceof Float32Array)
        || !(skyline.normals instanceof Float32Array)
        || !(skyline.colors instanceof Float32Array)
        || !(skyline.indices instanceof Uint32Array || skyline.indices instanceof Uint16Array)) {
      throw new CacheValidationError('Settlement skyline missing typed positions, normals, colors, or indices.');
    }
    if (skyline.positions.length % 3 !== 0
        || skyline.normals.length !== skyline.positions.length
        || skyline.colors.length !== skyline.positions.length
        || skyline.indices.length % 3 !== 0) {
      throw new CacheValidationError('Settlement skyline buffer lengths are inconsistent.');
    }
    if (!validSphere(skyline.sphere) || !validDistrictRanges(skyline)) {
      throw new CacheValidationError('Settlement skyline sphere or district ranges are invalid.');
    }

    const vertexCount = skyline.positions.length / 3;
    // Compact index storage to Uint16Array when vertexCount <= 65535 (halves index bytes in DDC!).
    let storedIndices = skyline.indices;
    if (vertexCount <= 65535 && skyline.indices instanceof Uint32Array) {
      storedIndices = new Uint16Array(skyline.indices.length);
      for (let i = 0; i < skyline.indices.length; i += 1) {
        storedIndices[i] = skyline.indices[i];
      }
    }

    const arrays = [
      { name: 'positions', array: skyline.positions },
      { name: 'normals', array: skyline.normals },
      { name: 'colors', array: skyline.colors },
      { name: 'indices', array: storedIndices },
    ];

    let dataOffset = 0;
    const sections = [];
    for (const { name, array } of arrays) {
      dataOffset = align8(dataOffset);
      sections.push({
        name,
        type: arrayTypeName(array),
        length: array.length,
        byteOffset: dataOffset,
        byteLength: array.byteLength,
      });
      dataOffset += array.byteLength;
    }

    const meta = {
      hasEnvelope,
      settlementId: hasEnvelope ? record.settlementId : null,
      plan: hasEnvelope ? (record.plan ?? null) : null,
      vertexCount,
      sphere: skyline.sphere,
      aabb: skyline.aabb ?? null,
      geometricError: skyline.geometricError ?? 2.2,
      districts: skyline.districts ?? [],
      sections,
    };

    const metaBytes = textEncoder.encode(JSON.stringify(meta));
    const headerLength = align8(8 + metaBytes.byteLength);
    const totalBytes = headerLength + dataOffset;
    const buffer = new ArrayBuffer(totalBytes);
    const view = new DataView(buffer);
    const out = new Uint8Array(buffer);

    view.setUint32(0, PAYLOAD_MAGIC, true);
    view.setUint32(4, metaBytes.byteLength, true);
    out.set(metaBytes, 8);

    for (let i = 0; i < arrays.length; i += 1) {
      const { array } = arrays[i];
      const { byteOffset } = sections[i];
      out.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), headerLength + byteOffset);
    }
    return out;
  },

  decode(payload) {
    if (!(payload instanceof Uint8Array) || payload.byteLength < 8) {
      throw new CacheCorruptionError('Settlement skyline payload is truncated.');
    }
    const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    if (view.getUint32(0, true) !== PAYLOAD_MAGIC) {
      throw new CacheCorruptionError('Settlement skyline payload has invalid magic.');
    }
    const metaLength = view.getUint32(4, true);
    if (metaLength === 0 || metaLength > payload.byteLength - 8) {
      throw new CacheCorruptionError('Settlement skyline metadata length is out of bounds.');
    }
    const headerLength = align8(8 + metaLength);
    if (headerLength > payload.byteLength) {
      throw new CacheCorruptionError('Settlement skyline header alignment is out of bounds.');
    }

    let meta;
    try {
      meta = JSON.parse(textDecoder.decode(payload.subarray(8, 8 + metaLength)));
    } catch (error) {
      throw new CacheCorruptionError('Settlement skyline metadata JSON is corrupt.', { cause: error });
    }

    if (!Number.isInteger(meta?.vertexCount) || meta.vertexCount < 0
        || !validSphere(meta.sphere) || !validAabb(meta.aabb)
        || !Number.isFinite(meta.geometricError) || meta.geometricError <= 0
        || !Array.isArray(meta.sections) || meta.sections.length !== 4) {
      throw new CacheCorruptionError('Settlement skyline header fields are invalid.');
    }

    const decodedArrays = new Map();
    const dataBytes = payload.byteLength - headerLength;
    for (const section of meta.sections) {
      const Ctor = TYPED_ARRAY_CTORS[section?.type];
      if (!Ctor || typeof section.name !== 'string' || decodedArrays.has(section.name)) {
        throw new CacheCorruptionError(`Invalid or duplicate settlement skyline section: ${section?.name}`);
      }
      if (!Number.isInteger(section.length) || section.length < 0
          || !Number.isInteger(section.byteOffset) || section.byteOffset < 0
          || !Number.isInteger(section.byteLength) || section.byteLength < 0
          || section.byteLength !== section.length * Ctor.BYTES_PER_ELEMENT
          || section.byteOffset + section.byteLength > dataBytes) {
        throw new CacheCorruptionError(`Settlement skyline section ${section.name} bounds are invalid.`);
      }
      const copy = new ArrayBuffer(section.byteLength);
      new Uint8Array(copy).set(
        payload.subarray(headerLength + section.byteOffset, headerLength + section.byteOffset + section.byteLength),
      );
      decodedArrays.set(section.name, new Ctor(copy));
    }

    const positions = decodedArrays.get('positions');
    const normals = decodedArrays.get('normals');
    const colors = decodedArrays.get('colors');
    const rawIndices = decodedArrays.get('indices');

    if (!(positions instanceof Float32Array) || positions.length !== meta.vertexCount * 3
        || !(normals instanceof Float32Array) || normals.length !== positions.length
        || !(colors instanceof Float32Array) || colors.length !== positions.length
        || !(rawIndices instanceof Uint32Array || rawIndices instanceof Uint16Array)
        || rawIndices.length % 3 !== 0) {
      throw new CacheCorruptionError('Settlement skyline decoded buffer shapes do not match header.');
    }

    assertFiniteFloats(positions, 'positions');
    assertFiniteFloats(normals, 'normals');
    assertFiniteFloats(colors, 'colors');

    // Restore canonical Uint32Array indices while verifying index bounds against vertexCount.
    const indices = rawIndices instanceof Uint32Array ? rawIndices : new Uint32Array(rawIndices.length);
    for (let i = 0; i < rawIndices.length; i += 1) {
      const idx = rawIndices[i];
      if (idx >= meta.vertexCount) {
        throw new CacheCorruptionError(`Settlement skyline index ${idx} out of bounds (${meta.vertexCount}).`);
      }
      if (indices !== rawIndices) indices[i] = idx;
    }

    const skyline = {
      positions,
      normals,
      colors,
      indices,
      sphere: meta.sphere,
      aabb: meta.aabb,
      geometricError: meta.geometricError,
      districts: Array.isArray(meta.districts) ? meta.districts : [],
    };
    if (!validDistrictRanges(skyline)) {
      throw new CacheCorruptionError('Settlement skyline district ranges failed validation.');
    }

    if (meta.hasEnvelope) {
      return {
        settlementId: meta.settlementId,
        plan: meta.plan ? Object.freeze(meta.plan) : null,
        skyline,
      };
    }
    return skyline;
  },
});
