import { ARTIFACT_TYPE } from './DerivedCacheKey.js';
import { CacheCorruptionError, CacheValidationError } from './DerivedCacheErrors.js';

const PAYLOAD_MAGIC = 0x484c4431; // "HLD1"
const VALID_KINDS = new Set(['construction', 'geology', 'canopy', 'regional']);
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
      throw new CacheCorruptionError(`HLOD cluster ${label} contains non-finite float at index ${i}.`);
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

function validEnds(ends, count) {
  return Array.isArray(ends) && ends.length > 0 && ends.at(-1) === count
    && ends.every((end, i) => Number.isSafeInteger(end) && end % 3 === 0 && end > (ends[i - 1] ?? 0));
}

function validAabb(aabb) {
  return Boolean(
    aabb
    && ['minX', 'maxX', 'minY', 'maxY', 'minZ', 'maxZ'].every(k => Number.isFinite(aabb[k])),
  );
}

export function estimateHlodClusterBytes(cluster) {
  if (!cluster || typeof cluster !== 'object') return 0;
  return (cluster.positions?.byteLength ?? 0)
    + (cluster.normals?.byteLength ?? 0)
    + (cluster.colors?.byteLength ?? 0)
    + (cluster.uvs?.byteLength ?? 0)
    + (cluster.indices?.byteLength ?? 0)
    + (cluster.lobeData?.byteLength ?? 0)
    + 256;
}

/**
 * Compact binary serializer/validator for `CACHE_DOMAINS.HLOD_CLUSTER` (`drusniel.hlod-cluster`).
 * Supports:
 *  - Indexed mesh hull clusters (`positions`, `normals`, optional `colors`/`uvs`, `indices`)
 *  - Compact canopy stand lobe tables (`lobeData`, `lobeStride`)
 */
export const HlodClusterCodec = Object.freeze({
  artifactType: ARTIFACT_TYPE.HLOD_CLUSTER,
  estimateBytes: estimateHlodClusterBytes,

  encode(cluster) {
    if (!cluster || typeof cluster !== 'object' || !VALID_KINDS.has(cluster.kind)) {
      throw new CacheValidationError('HLOD cluster requires a valid kind (construction | geology | canopy | regional).');
    }
    if (typeof cluster.clusterId !== 'string' || cluster.clusterId.length === 0) {
      throw new CacheValidationError('HLOD cluster requires a non-empty clusterId.');
    }
    if (!validSphere(cluster.sphere) || !validAabb(cluster.aabb)
        || !Number.isFinite(cluster.geometricError) || cluster.geometricError <= 0) {
      throw new CacheValidationError('HLOD cluster requires valid sphere, aabb, and positive geometricError.');
    }

    if (cluster.kind === 'regional' && (!validEnds(cluster.ends, cluster.indices?.length)
        || !cluster.uvs || !cluster.colors || cluster.lobeData)) {
      throw new CacheValidationError('Invalid regional HLOD draw ranges.');
    }
    const arrays = [];
    let vertexCount = 0;
    let lobeStride = 0;

    if (cluster.lobeData instanceof Float32Array) {
      lobeStride = Number.isInteger(cluster.lobeStride) && cluster.lobeStride > 0 ? cluster.lobeStride : 12;
      if (cluster.lobeData.length % lobeStride !== 0) {
        throw new CacheValidationError('HLOD canopy lobeData length is not a multiple of lobeStride.');
      }
      arrays.push({ name: 'lobeData', array: cluster.lobeData });
    } else {
      if (!(cluster.positions instanceof Float32Array) || cluster.positions.length % 3 !== 0
          || !(cluster.normals instanceof Float32Array) || cluster.normals.length !== cluster.positions.length
          || !(cluster.indices instanceof Uint16Array || cluster.indices instanceof Uint32Array)
          || cluster.indices.length % 3 !== 0) {
        throw new CacheValidationError('HLOD mesh cluster requires typed positions, normals, and triangle indices.');
      }
      vertexCount = cluster.positions.length / 3;
      arrays.push({ name: 'positions', array: cluster.positions });
      arrays.push({ name: 'normals', array: cluster.normals });
      if (cluster.colors instanceof Float32Array) {
        if (cluster.colors.length !== cluster.positions.length) {
          throw new CacheValidationError('HLOD cluster colors length mismatch.');
        }
        arrays.push({ name: 'colors', array: cluster.colors });
      }
      if (cluster.uvs instanceof Float32Array) {
        if (cluster.uvs.length !== vertexCount * 2) {
          throw new CacheValidationError('HLOD cluster uvs length mismatch.');
        }
        arrays.push({ name: 'uvs', array: cluster.uvs });
      }
      let storedIndices = cluster.indices;
      if (vertexCount <= 65535 && cluster.indices instanceof Uint32Array) {
        storedIndices = new Uint16Array(cluster.indices.length);
        for (let i = 0; i < cluster.indices.length; i += 1) storedIndices[i] = cluster.indices[i];
      }
      arrays.push({ name: 'indices', array: storedIndices });
    }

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
      kind: cluster.kind,
      clusterId: cluster.clusterId,
      origin: cluster.origin ?? null,
      ...(cluster.kind === 'regional' ? { ends: cluster.ends } : {}),
      styleKey: cluster.styleKey ?? null,
      vertexCount,
      lobeStride,
      sphere: cluster.sphere,
      aabb: cluster.aabb,
      geometricError: cluster.geometricError,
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
      throw new CacheCorruptionError('HLOD cluster payload is truncated.');
    }
    const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    if (view.getUint32(0, true) !== PAYLOAD_MAGIC) {
      throw new CacheCorruptionError('HLOD cluster payload has invalid magic.');
    }
    const metaLength = view.getUint32(4, true);
    if (metaLength === 0 || metaLength > payload.byteLength - 8) {
      throw new CacheCorruptionError('HLOD cluster metadata length is out of bounds.');
    }
    const headerLength = align8(8 + metaLength);
    if (headerLength > payload.byteLength) {
      throw new CacheCorruptionError('HLOD cluster header alignment is out of bounds.');
    }

    let meta;
    try {
      meta = JSON.parse(textDecoder.decode(payload.subarray(8, 8 + metaLength)));
    } catch (error) {
      throw new CacheCorruptionError('HLOD cluster metadata JSON is corrupt.', { cause: error });
    }

    if (!VALID_KINDS.has(meta?.kind)
        || typeof meta.clusterId !== 'string' || !meta.clusterId
        || !validSphere(meta.sphere) || !validAabb(meta.aabb)
        || !Number.isFinite(meta.geometricError) || meta.geometricError <= 0
        || !Array.isArray(meta.sections) || meta.sections.length === 0) {
      throw new CacheCorruptionError('HLOD cluster header fields are invalid.');
    }

    const decodedArrays = new Map();
    const dataBytes = payload.byteLength - headerLength;
    for (const section of meta.sections) {
      const Ctor = TYPED_ARRAY_CTORS[section?.type];
      if (!Ctor || typeof section.name !== 'string' || decodedArrays.has(section.name)) {
        throw new CacheCorruptionError(`Invalid or duplicate HLOD cluster section: ${section?.name}`);
      }
      if (!Number.isInteger(section.length) || section.length < 0
          || !Number.isInteger(section.byteOffset) || section.byteOffset < 0
          || !Number.isInteger(section.byteLength) || section.byteLength < 0
          || section.byteLength !== section.length * Ctor.BYTES_PER_ELEMENT
          || section.byteOffset + section.byteLength > dataBytes) {
        throw new CacheCorruptionError(`HLOD cluster section ${section.name} bounds are invalid.`);
      }
      const copy = new ArrayBuffer(section.byteLength);
      new Uint8Array(copy).set(
        payload.subarray(headerLength + section.byteOffset, headerLength + section.byteOffset + section.byteLength),
      );
      decodedArrays.set(section.name, new Ctor(copy));
    }

    if (meta.kind === 'regional' && (!validEnds(meta.ends, decodedArrays.get('indices')?.length)
        || !decodedArrays.has('uvs') || !decodedArrays.has('colors') || decodedArrays.has('lobeData'))) {
      throw new CacheCorruptionError('Invalid regional HLOD draw ranges.');
    }
    if (decodedArrays.has('lobeData')) {
      const lobeData = decodedArrays.get('lobeData');
      const stride = meta.lobeStride;
      if (!(lobeData instanceof Float32Array) || !Number.isInteger(stride) || stride <= 0
          || lobeData.length % stride !== 0) {
        throw new CacheCorruptionError('HLOD cluster lobeData shape is corrupt.');
      }
      assertFiniteFloats(lobeData, 'lobeData');
      return {
        kind: meta.kind,
        clusterId: meta.clusterId,
        origin: meta.origin ?? null,
        lobeStride: stride,
        lobeCount: lobeData.length / stride,
        lobeData,
        sphere: meta.sphere,
        aabb: meta.aabb,
        geometricError: meta.geometricError,
      };
    }

    const positions = decodedArrays.get('positions');
    const normals = decodedArrays.get('normals');
    const colors = decodedArrays.get('colors') ?? null;
    const uvs = decodedArrays.get('uvs') ?? null;
    const rawIndices = decodedArrays.get('indices');

    if (!(positions instanceof Float32Array) || positions.length !== meta.vertexCount * 3
        || !(normals instanceof Float32Array) || normals.length !== positions.length
        || !(rawIndices instanceof Uint16Array || rawIndices instanceof Uint32Array)
        || rawIndices.length % 3 !== 0) {
      throw new CacheCorruptionError('HLOD mesh cluster decoded buffer shapes do not match header.');
    }
    if (colors && (!(colors instanceof Float32Array) || colors.length !== positions.length)) {
      throw new CacheCorruptionError('HLOD mesh cluster colors length mismatch.');
    }
    if (uvs && (!(uvs instanceof Float32Array) || uvs.length !== meta.vertexCount * 2)) {
      throw new CacheCorruptionError('HLOD mesh cluster uvs length mismatch.');
    }

    assertFiniteFloats(positions, 'positions');
    assertFiniteFloats(normals, 'normals');
    if (colors) assertFiniteFloats(colors, 'colors');
    if (uvs) assertFiniteFloats(uvs, 'uvs');

    for (let i = 0; i < rawIndices.length; i += 1) {
      if (rawIndices[i] >= meta.vertexCount) {
        throw new CacheCorruptionError(`HLOD cluster index ${rawIndices[i]} out of bounds (${meta.vertexCount}).`);
      }
    }

    return {
      kind: meta.kind,
      clusterId: meta.clusterId,
      origin: meta.origin ?? null,
      ...(meta.kind === 'regional' ? { ends: meta.ends } : {}),
      styleKey: meta.styleKey ?? null,
      positions,
      normals,
      ...(colors ? { colors } : {}),
      ...(uvs ? { uvs } : {}),
      indices: rawIndices,
      sphere: meta.sphere,
      aabb: meta.aabb,
      geometricError: meta.geometricError,
    };
  },
});
