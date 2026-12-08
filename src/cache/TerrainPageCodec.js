import { ARTIFACT_TYPE } from './DerivedCacheKey.js';
import { CacheCorruptionError, CacheValidationError } from './DerivedCacheErrors.js';
import { chunkKey } from '../editor/world/WorldCoordinates.js';

const PAYLOAD_MAGIC = 0x54504731; // "TPG1"
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const TYPED_ARRAY_CTORS = Object.freeze({
  Uint8Array,
  Uint16Array,
  Uint32Array,
  Float32Array,
});

const REQUIRED_ARRAYS = Object.freeze([
  ['tiles', 'Uint8Array'],
  ['heights', 'Float32Array'],
  ['tilePixels', 'Uint8Array'],
  ['surfaceMaskPixels', 'Uint8Array'],
  ['surfaceMaskTexturePixels', 'Uint8Array'],
  ['snowBiomeCover', 'Uint8Array'],
  ['waterFieldPixels', 'Uint16Array'],
  ['waterFlowPixels', 'Uint8Array'],
  ['waterAppearancePixels', 'Uint8Array'],
]);

const OPTIONAL_ARRAYS = Object.freeze([
  ['envField', 'Uint8Array'],
  ['aridEcotone', 'Uint8Array'],
]);

const MAX_SECTIONS = 32;

function align4(offset) {
  return Math.ceil(offset / 4) * 4;
}

function arrayTypeName(value) {
  if (value instanceof Uint8Array) return 'Uint8Array';
  if (value instanceof Uint16Array) return 'Uint16Array';
  if (value instanceof Uint32Array) return 'Uint32Array';
  if (value instanceof Float32Array) return 'Float32Array';
  return null;
}

function assertFiniteFloatArray(array, label) {
  for (let i = 0; i < array.length; i += 1) {
    if (!Number.isFinite(array[i])) {
      throw new CacheCorruptionError(`Terrain page ${label} contains non-finite float at index ${i}.`);
    }
  }
}

function estimateScatterBytes(scatter) {
  if (!scatter) return 0;
  return (scatter.base?.byteLength ?? 0) + (scatter.parameters?.byteLength ?? 0);
}

export function estimateTerrainPageBytes(page) {
  if (!page || typeof page !== 'object') return 0;
  let total = 0;
  for (const [field] of REQUIRED_ARRAYS) {
    if (ArrayBuffer.isView(page[field])) total += page[field].byteLength;
  }
  for (const [field] of OPTIONAL_ARRAYS) {
    if (ArrayBuffer.isView(page[field])) total += page[field].byteLength;
  }
  total += estimateScatterBytes(page.grassScatter);
  total += estimateScatterBytes(page.flowerScatter);
  return total;
}

function collectScatterMeta(scatter, prefix, arrays) {
  if (!scatter || typeof scatter !== 'object') return null;
  if (!(scatter.base instanceof Float32Array) || !(scatter.parameters instanceof Float32Array)) {
    throw new CacheValidationError(`Invalid ${prefix} scatter buffers on terrain page.`);
  }
  arrays.push({ name: `${prefix}.base`, array: scatter.base });
  arrays.push({ name: `${prefix}.parameters`, array: scatter.parameters });
  const hasInstances = Number.isInteger(scatter.count) && scatter.count > 0;
  return {
    count: scatter.count,
    ...(Number.isFinite(scatter.clumpsPerCell) ? { clumpsPerCell: scatter.clumpsPerCell } : {}),
    ...(Number.isFinite(scatter.sampleLimit) ? { sampleLimit: scatter.sampleLimit } : {}),
    minimumHeight: hasInstances && Number.isFinite(scatter.minimumHeight) ? scatter.minimumHeight : null,
    maximumHeight: hasInstances && Number.isFinite(scatter.maximumHeight) ? scatter.maximumHeight : null,
  };
}

function decodeScatterBlock(metaBlock, prefix, decodedArrays) {
  if (!metaBlock) return null;
  if (!Number.isInteger(metaBlock.count) || metaBlock.count < 0) {
    throw new CacheCorruptionError(`Terrain page decoded ${prefix} has invalid count.`);
  }
  const base = decodedArrays.get(`${prefix}.base`);
  const parameters = decodedArrays.get(`${prefix}.parameters`);
  if (!(base instanceof Float32Array) || !(parameters instanceof Float32Array)) {
    throw new CacheCorruptionError(`Terrain page decoded ${prefix} buffers are missing.`);
  }
  if (base.length < metaBlock.count * 3 || parameters.length < metaBlock.count * 4) {
    throw new CacheCorruptionError(`Terrain page decoded ${prefix} buffers are smaller than count.`);
  }
  assertFiniteFloatArray(base, `${prefix}.base`);
  assertFiniteFloatArray(parameters, `${prefix}.parameters`);
  const minimumHeight = metaBlock.count === 0 && metaBlock.minimumHeight === null
    ? Number.POSITIVE_INFINITY
    : metaBlock.minimumHeight;
  const maximumHeight = metaBlock.count === 0 && metaBlock.maximumHeight === null
    ? Number.NEGATIVE_INFINITY
    : metaBlock.maximumHeight;
  if (metaBlock.count > 0 && (!Number.isFinite(minimumHeight) || !Number.isFinite(maximumHeight))) {
    throw new CacheCorruptionError(`Terrain page decoded ${prefix} has non-finite height bounds.`);
  }
  return {
    ...metaBlock,
    minimumHeight,
    maximumHeight,
    base,
    parameters,
  };
}

export const TerrainPageCodec = Object.freeze({
  artifactType: ARTIFACT_TYPE.TERRAIN_PAGE,
  estimateBytes: estimateTerrainPageBytes,

  encode(page) {
    if (!page || typeof page !== 'object') {
      throw new CacheValidationError('Cannot encode empty terrain page.');
    }
    if (!Number.isSafeInteger(page.chunkX) || !Number.isSafeInteger(page.chunkZ)) {
      throw new CacheValidationError('Terrain page chunk coordinates must be safe integers.');
    }
    if (!(page.tiles instanceof Uint8Array) || !(page.heights instanceof Float32Array)) {
      throw new CacheValidationError('Terrain page is missing tiles or heights typed arrays.');
    }
    const chunkSize = Math.round(Math.sqrt(page.tiles.length));
    if (chunkSize < 1 || chunkSize * chunkSize !== page.tiles.length) {
      throw new CacheValidationError('Terrain page tiles length must be a square chunkSize^2.');
    }
    if (page.heights.length !== (chunkSize + 1) ** 2) {
      throw new CacheValidationError('Terrain page heights length must be (chunkSize + 1)^2.');
    }

    const arrays = [];
    for (const [field, expectedType] of REQUIRED_ARRAYS) {
      const arr = page[field];
      if (!arr || arrayTypeName(arr) !== expectedType) {
        throw new CacheValidationError(`Terrain page missing or invalid ${field} (${expectedType}).`);
      }
      arrays.push({ name: field, array: arr });
    }
    for (const [field, expectedType] of OPTIONAL_ARRAYS) {
      const arr = page[field];
      if (arr === null || arr === undefined) continue;
      if (arrayTypeName(arr) !== expectedType) {
        throw new CacheValidationError(`Terrain page optional ${field} has invalid type.`);
      }
      arrays.push({ name: field, array: arr });
    }

    const grassScatterMeta = collectScatterMeta(page.grassScatter, 'grassScatter', arrays);
    const flowerScatterMeta = collectScatterMeta(page.flowerScatter, 'flowerScatter', arrays);

    let dataOffset = 0;
    const sections = [];
    for (const { name, array } of arrays) {
      dataOffset = align4(dataOffset);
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
      chunkX: page.chunkX,
      chunkZ: page.chunkZ,
      originX: page.originX,
      originZ: page.originZ,
      chunkSize,
      hasAridEcotone: Boolean(page.hasAridEcotone),
      waterFieldWidth: page.waterFieldWidth,
      waterFieldHeight: page.waterFieldHeight,
      waterFieldSurfaceOrigin: page.waterFieldSurfaceOrigin,
      waterFlowWidth: page.waterFlowWidth,
      waterFlowHeight: page.waterFlowHeight,
      waterFieldRevision: page.waterFieldRevision ?? 1,
      grassScatter: grassScatterMeta,
      flowerScatter: flowerScatterMeta,
      sections,
    };

    const metaBytes = textEncoder.encode(JSON.stringify(meta));
    const headerLength = align4(8 + metaBytes.byteLength);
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
      const src = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      out.set(src, headerLength + byteOffset);
    }

    return out;
  },

  decode(payload) {
    if (!(payload instanceof Uint8Array) || payload.byteLength < 8) {
      throw new CacheCorruptionError('Terrain page payload is truncated.');
    }
    const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    if (view.getUint32(0, true) !== PAYLOAD_MAGIC) {
      throw new CacheCorruptionError('Terrain page payload has invalid magic.');
    }
    const metaLength = view.getUint32(4, true);
    if (metaLength === 0 || metaLength > payload.byteLength - 8) {
      throw new CacheCorruptionError('Terrain page payload metadata length is out of bounds.');
    }
    const headerLength = align4(8 + metaLength);
    if (headerLength > payload.byteLength) {
      throw new CacheCorruptionError('Terrain page payload metadata alignment is out of bounds.');
    }

    let meta;
    try {
      meta = JSON.parse(textDecoder.decode(payload.subarray(8, 8 + metaLength)));
    } catch (error) {
      throw new CacheCorruptionError('Terrain page payload metadata JSON is corrupt.', { cause: error });
    }

    if (!Number.isSafeInteger(meta?.chunkX) || !Number.isSafeInteger(meta?.chunkZ)
        || !Number.isInteger(meta?.chunkSize) || meta.chunkSize < 1 || meta.chunkSize > 512) {
      throw new CacheCorruptionError('Terrain page payload has invalid chunk coordinates or chunkSize.');
    }
    if (meta.originX !== meta.chunkX * meta.chunkSize || meta.originZ !== meta.chunkZ * meta.chunkSize) {
      throw new CacheCorruptionError('Terrain page payload origin does not match chunk coordinates.');
    }
    if (!Number.isFinite(meta.waterFieldSurfaceOrigin)) {
      throw new CacheCorruptionError('Terrain page payload has non-finite waterFieldSurfaceOrigin.');
    }
    for (const dimField of ['waterFieldWidth', 'waterFieldHeight', 'waterFlowWidth', 'waterFlowHeight']) {
      if (!Number.isInteger(meta[dimField]) || meta[dimField] < 1 || meta[dimField] > 1024) {
        throw new CacheCorruptionError(`Terrain page payload has invalid ${dimField}.`);
      }
    }
    if (!Array.isArray(meta.sections) || meta.sections.length > MAX_SECTIONS) {
      throw new CacheCorruptionError('Terrain page payload has missing or oversized section manifest.');
    }

    const decodedArrays = new Map();
    const dataBytes = payload.byteLength - headerLength;
    for (const section of meta.sections) {
      const Ctor = TYPED_ARRAY_CTORS[section?.type];
      if (!Ctor || typeof section.name !== 'string') {
        throw new CacheCorruptionError(`Unknown terrain page section type: ${section?.type}`);
      }
      if (decodedArrays.has(section.name)) {
        throw new CacheCorruptionError(`Duplicate terrain page section: ${section.name}`);
      }
      if (!Number.isInteger(section.length) || section.length < 0
          || !Number.isInteger(section.byteOffset) || section.byteOffset < 0
          || !Number.isInteger(section.byteLength) || section.byteLength < 0
          || section.byteLength !== section.length * Ctor.BYTES_PER_ELEMENT
          || section.byteOffset + section.byteLength > dataBytes) {
        throw new CacheCorruptionError(`Terrain page section ${section.name} bounds are invalid.`);
      }
      // Copy into a fresh aligned ArrayBuffer so TypedArray views are always properly aligned.
      const copy = new ArrayBuffer(section.byteLength);
      new Uint8Array(copy).set(
        payload.subarray(headerLength + section.byteOffset, headerLength + section.byteOffset + section.byteLength),
      );
      decodedArrays.set(section.name, new Ctor(copy));
    }

    const page = {
      key: chunkKey(meta.chunkX, meta.chunkZ),
      chunkX: meta.chunkX,
      chunkZ: meta.chunkZ,
      originX: meta.originX,
      originZ: meta.originZ,
      renderPixelsDirty: false,
      hasAridEcotone: Boolean(meta.hasAridEcotone),
      waterFieldWidth: meta.waterFieldWidth,
      waterFieldHeight: meta.waterFieldHeight,
      waterFieldSurfaceOrigin: meta.waterFieldSurfaceOrigin,
      waterFlowWidth: meta.waterFlowWidth,
      waterFlowHeight: meta.waterFlowHeight,
      waterFieldRevision: Number.isSafeInteger(meta.waterFieldRevision) ? meta.waterFieldRevision : 1,
      envField: null,
      aridEcotone: null,
    };

    for (const [field, expectedType] of REQUIRED_ARRAYS) {
      const arr = decodedArrays.get(field);
      if (!arr || arrayTypeName(arr) !== expectedType) {
        throw new CacheCorruptionError(`Terrain page decoded payload missing required ${field}.`);
      }
      page[field] = arr;
    }
    for (const [field, expectedType] of OPTIONAL_ARRAYS) {
      const arr = decodedArrays.get(field);
      if (arr !== undefined) {
        if (arrayTypeName(arr) !== expectedType) {
          throw new CacheCorruptionError(`Terrain page decoded payload has invalid ${field}.`);
        }
        page[field] = arr;
      }
    }

    if (page.tiles.length !== meta.chunkSize ** 2) {
      throw new CacheCorruptionError('Terrain page decoded tiles length mismatch.');
    }
    if (page.heights.length !== (meta.chunkSize + 1) ** 2) {
      throw new CacheCorruptionError('Terrain page decoded heights length mismatch.');
    }
    assertFiniteFloatArray(page.heights, 'heights');

    if (meta.grassScatter) {
      page.grassScatter = decodeScatterBlock(meta.grassScatter, 'grassScatter', decodedArrays);
    }

    if (meta.flowerScatter) {
      page.flowerScatter = decodeScatterBlock(meta.flowerScatter, 'flowerScatter', decodedArrays);
    }

    return page;
  },
});
