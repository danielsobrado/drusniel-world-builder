import { ARTIFACT_TYPE } from './DerivedCacheKey.js';
import { CacheCorruptionError, CacheValidationError } from './DerivedCacheErrors.js';
import { sampleTableBuffers } from '../editor/world/PreparedSampleTable.js';

const PAYLOAD_MAGIC = 0x504c4331; // "PLC1"
const MAX_SECTIONS = 128;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const TYPED_ARRAY_CTORS = Object.freeze({
  Uint8Array,
  Uint32Array,
  Float32Array,
  Float64Array,
});

function align8(offset) {
  return Math.ceil(offset / 8) * 8;
}

function arrayTypeName(value) {
  if (value instanceof Uint8Array) return 'Uint8Array';
  if (value instanceof Uint32Array) return 'Uint32Array';
  if (value instanceof Float32Array) return 'Float32Array';
  if (value instanceof Float64Array) return 'Float64Array';
  return null;
}

function assertFiniteFloats(array, label) {
  for (let i = 0; i < array.length; i += 1) {
    if (!Number.isFinite(array[i])) {
      throw new CacheCorruptionError(`Placement chunk ${label} contains non-finite float at index ${i}.`);
    }
  }
}

export function estimatePlacementChunkBytes(page) {
  if (!page || typeof page !== 'object') return 0;
  if (Number.isFinite(page.arrayBytes) && page.arrayBytes > 0) return page.arrayBytes;
  let total = (page.tiles?.byteLength ?? 0) + (page.canonicalHeights?.byteLength ?? 0);
  for (const field of Object.values(page.fields ?? {})) {
    total += field?.distances?.byteLength ?? 0;
  }
  for (const buffer of [...sampleTableBuffers(page.forestSamples), ...sampleTableBuffers(page.rockNodes)]) {
    total += buffer.byteLength;
  }
  return total;
}

function collectSampleTable(table, prefix, arrays) {
  if (!table || typeof table !== 'object') return null;
  if (!(table.coordinates instanceof Float64Array) || !Array.isArray(table.columns)) {
    throw new CacheValidationError(`Invalid ${prefix} sample table on placement chunk.`);
  }
  arrays.push({ name: `${prefix}.coordinates`, array: table.coordinates });
  const columns = table.columns.map((col, idx) => {
    const valType = arrayTypeName(col.values);
    if (!valType || !(col.present instanceof Uint8Array)) {
      throw new CacheValidationError(`Invalid column ${col?.name} in ${prefix} sample table.`);
    }
    const valName = `${prefix}.col.${idx}.values`;
    const presName = `${prefix}.col.${idx}.present`;
    arrays.push({ name: valName, array: col.values });
    arrays.push({ name: presName, array: col.present });
    return {
      name: col.name,
      numeric: Boolean(col.numeric),
      dictionary: Array.isArray(col.dictionary) ? col.dictionary : [],
      valuesSection: valName,
      presentSection: presName,
    };
  });
  return { size: table.size, columns };
}

function restoreSampleTable(metaTable, prefix, decodedArrays) {
  if (!metaTable) return null;
  if (!Number.isInteger(metaTable.size) || metaTable.size < 0 || !Array.isArray(metaTable.columns)) {
    throw new CacheCorruptionError(`Corrupt ${prefix} sample table metadata.`);
  }
  const coordinates = decodedArrays.get(`${prefix}.coordinates`);
  if (!(coordinates instanceof Float64Array) || coordinates.length !== metaTable.size * 2) {
    throw new CacheCorruptionError(`Corrupt ${prefix}.coordinates buffer.`);
  }
  assertFiniteFloats(coordinates, `${prefix}.coordinates`);
  const columns = metaTable.columns.map((col) => {
    const values = decodedArrays.get(col.valuesSection);
    const present = decodedArrays.get(col.presentSection);
    const expectedCtor = col.numeric ? Float64Array : Uint32Array;
    if (!(values instanceof expectedCtor) || values.length !== metaTable.size) {
      throw new CacheCorruptionError(`Corrupt ${prefix} column ${col.name} values.`);
    }
    if (!(present instanceof Uint8Array) || present.length !== metaTable.size) {
      throw new CacheCorruptionError(`Corrupt ${prefix} column ${col.name} present flags.`);
    }
    return {
      name: col.name,
      numeric: Boolean(col.numeric),
      values,
      present,
      dictionary: Array.isArray(col.dictionary) ? col.dictionary : [],
    };
  });
  return { coordinates, columns, size: metaTable.size };
}

export const PlacementChunkCodec = Object.freeze({
  artifactType: ARTIFACT_TYPE.VEGETATION,
  estimateBytes: estimatePlacementChunkBytes,

  encode(page) {
    if (!page || typeof page !== 'object') {
      throw new CacheValidationError('Cannot encode empty placement chunk.');
    }
    if (!Number.isSafeInteger(page.chunkX) || !Number.isSafeInteger(page.chunkZ)) {
      throw new CacheValidationError('Placement chunk coordinates must be safe integers.');
    }
    if (!(page.tiles instanceof Uint8Array) || !(page.canonicalHeights instanceof Float64Array)) {
      throw new CacheValidationError('Placement chunk missing tiles or canonicalHeights.');
    }
    const chunkSize = Math.round(Math.sqrt(page.tiles.length));
    if (chunkSize < 1 || chunkSize * chunkSize !== page.tiles.length) {
      throw new CacheValidationError('Placement chunk tiles must be square.');
    }
    if (page.canonicalHeights.length !== (chunkSize + 1) ** 2) {
      throw new CacheValidationError('Placement chunk canonicalHeights length mismatch.');
    }

    const arrays = [
      { name: 'tiles', array: page.tiles },
      { name: 'canonicalHeights', array: page.canonicalHeights },
    ];

    const fieldMetas = [];
    for (const label of Object.keys(page.fields ?? {}).sort()) {
      const field = page.fields[label];
      if (!field || !(field.distances instanceof Float32Array)) {
        throw new CacheValidationError(`Placement chunk field ${label} missing Float32Array distances.`);
      }
      const sectionName = `field.${label}`;
      arrays.push({ name: sectionName, array: field.distances });
      fieldMetas.push({
        label,
        size: field.size,
        margin: field.margin,
        originX: field.originX,
        originZ: field.originZ,
        sectionName,
      });
    }

    const forestSamplesMeta = collectSampleTable(page.forestSamples, 'forestSamples', arrays);
    const rockNodesMeta = collectSampleTable(page.rockNodes, 'rockNodes', arrays);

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
      chunkX: page.chunkX,
      chunkZ: page.chunkZ,
      originX: page.originX,
      originZ: page.originZ,
      chunkSize,
      fields: fieldMetas,
      forestSamples: forestSamplesMeta,
      rockNodes: rockNodesMeta,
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
      throw new CacheCorruptionError('Placement chunk payload is truncated.');
    }
    const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    if (view.getUint32(0, true) !== PAYLOAD_MAGIC) {
      throw new CacheCorruptionError('Placement chunk payload has invalid magic.');
    }
    const metaLength = view.getUint32(4, true);
    if (metaLength === 0 || metaLength > payload.byteLength - 8) {
      throw new CacheCorruptionError('Placement chunk metadata length is out of bounds.');
    }
    const headerLength = align8(8 + metaLength);
    if (headerLength > payload.byteLength) {
      throw new CacheCorruptionError('Placement chunk header alignment is out of bounds.');
    }

    let meta;
    try {
      meta = JSON.parse(textDecoder.decode(payload.subarray(8, 8 + metaLength)));
    } catch (error) {
      throw new CacheCorruptionError('Placement chunk metadata JSON is corrupt.', { cause: error });
    }

    if (!Number.isSafeInteger(meta?.chunkX) || !Number.isSafeInteger(meta?.chunkZ)
        || !Number.isInteger(meta?.chunkSize) || meta.chunkSize < 1 || meta.chunkSize > 512) {
      throw new CacheCorruptionError('Placement chunk coordinates or chunkSize are invalid.');
    }
    if (meta.originX !== meta.chunkX * meta.chunkSize || meta.originZ !== meta.chunkZ * meta.chunkSize) {
      throw new CacheCorruptionError('Placement chunk origin does not match chunk coordinates.');
    }
    if (!Array.isArray(meta.sections) || meta.sections.length > MAX_SECTIONS) {
      throw new CacheCorruptionError('Placement chunk section manifest is invalid.');
    }

    const decodedArrays = new Map();
    const dataBytes = payload.byteLength - headerLength;
    for (const section of meta.sections) {
      const Ctor = TYPED_ARRAY_CTORS[section?.type];
      if (!Ctor || typeof section.name !== 'string' || decodedArrays.has(section.name)) {
        throw new CacheCorruptionError(`Invalid or duplicate placement chunk section: ${section?.name}`);
      }
      if (!Number.isInteger(section.length) || section.length < 0
          || !Number.isInteger(section.byteOffset) || section.byteOffset < 0
          || !Number.isInteger(section.byteLength) || section.byteLength < 0
          || section.byteLength !== section.length * Ctor.BYTES_PER_ELEMENT
          || section.byteOffset + section.byteLength > dataBytes) {
        throw new CacheCorruptionError(`Placement chunk section ${section.name} bounds are invalid.`);
      }
      const copy = new ArrayBuffer(section.byteLength);
      new Uint8Array(copy).set(
        payload.subarray(headerLength + section.byteOffset, headerLength + section.byteOffset + section.byteLength),
      );
      decodedArrays.set(section.name, new Ctor(copy));
    }

    const tiles = decodedArrays.get('tiles');
    const canonicalHeights = decodedArrays.get('canonicalHeights');
    if (!(tiles instanceof Uint8Array) || tiles.length !== meta.chunkSize ** 2) {
      throw new CacheCorruptionError('Placement chunk decoded tiles mismatch.');
    }
    if (!(canonicalHeights instanceof Float64Array) || canonicalHeights.length !== (meta.chunkSize + 1) ** 2) {
      throw new CacheCorruptionError('Placement chunk decoded canonicalHeights mismatch.');
    }
    assertFiniteFloats(canonicalHeights, 'canonicalHeights');

    const fields = {};
    for (const fm of meta.fields ?? []) {
      const distances = decodedArrays.get(fm.sectionName);
      if (!(distances instanceof Float32Array)
          || !Number.isInteger(fm.size) || fm.size < 1
          || distances.length !== fm.size * fm.size) {
        throw new CacheCorruptionError(`Placement chunk decoded field ${fm?.label} is invalid.`);
      }
      assertFiniteFloats(distances, `field.${fm.label}`);
      fields[fm.label] = {
        size: fm.size,
        margin: fm.margin,
        originX: fm.originX,
        originZ: fm.originZ,
        distances,
      };
    }

    const page = {
      chunkX: meta.chunkX,
      chunkZ: meta.chunkZ,
      originX: meta.originX,
      originZ: meta.originZ,
      tiles,
      canonicalHeights,
      fields,
    };
    const forestSamples = restoreSampleTable(meta.forestSamples, 'forestSamples', decodedArrays);
    if (forestSamples) page.forestSamples = forestSamples;
    const rockNodes = restoreSampleTable(meta.rockNodes, 'rockNodes', decodedArrays);
    if (rockNodes) page.rockNodes = rockNodes;
    page.arrayBytes = estimatePlacementChunkBytes(page);
    return page;
  },
});
