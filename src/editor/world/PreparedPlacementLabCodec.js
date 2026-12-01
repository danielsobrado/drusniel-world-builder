import { sampleTableBuffers } from './PreparedSampleTable.js';

const STRIDE = 16384;

function encodeArray(view) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += STRIDE) binary += String.fromCharCode(...bytes.subarray(i, i + STRIDE));
  return btoa(binary);
}

function decodeArray(encoded, Type, length) {
  const bytes = length * Type.BYTES_PER_ELEMENT;
  if (!Number.isSafeInteger(bytes) || bytes < 0 || typeof encoded !== 'string' ||
      encoded.length !== Math.ceil(bytes / 3) * 4) throw new Error('Invalid placement array size.');
  const binary = atob(encoded);
  if (binary.length !== bytes) throw new Error('Invalid placement array payload.');
  return new Type(Uint8Array.from(binary, char => char.charCodeAt(0)).buffer);
}

function validDictionaryValue(value) {
  return value === null || typeof value === 'string' || typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0));
}

function encodeTable(table) {
  if (!table) return null;
  if (!table.columns.every(column => column.dictionary.every(validDictionaryValue))) {
    throw new Error('Unsupported placement sample dictionary value.');
  }
  return { size: table.size, coordinates: encodeArray(table.coordinates),
    columns: table.columns.map(column => ({
      name: column.name, numeric: column.numeric, dictionary: column.dictionary,
      values: encodeArray(column.values), present: encodeArray(column.present),
    })) };
}

function decodeTable(table) {
  if (table === null) return undefined;
  if (!table || !Number.isSafeInteger(table.size) || table.size < 0 ||
      !Array.isArray(table.columns)) throw new Error('Invalid placement sample table.');
  const { size } = table;
  const coordinates = decodeArray(table.coordinates, Float64Array, size * 2);
  if (!coordinates.every(Number.isFinite)) throw new Error('Invalid placement coordinates.');
  const names = new Set();
  const columns = table.columns.map(column => {
    if (typeof column.name !== 'string' || !column.name || names.has(column.name) ||
        ['__proto__', 'constructor', 'prototype'].includes(column.name) ||
        typeof column.numeric !== 'boolean' || !Array.isArray(column.dictionary) ||
        !column.dictionary.every(validDictionaryValue)) {
      throw new Error('Invalid placement sample column.');
    }
    names.add(column.name);
    const values = decodeArray(column.values, column.numeric ? Float64Array : Uint32Array, size);
    const present = decodeArray(column.present, Uint8Array, size);
    if (!present.every((flag, i) => flag === 0 || (flag === 1 &&
      (column.numeric || values[i] < column.dictionary.length)))) throw new Error('Invalid placement sample index.');
    return { name: column.name, numeric: column.numeric, dictionary: column.dictionary, values, present };
  });
  return { size, coordinates, columns };
}

export function encodePreparedPlacement(page) {
  return JSON.stringify({
    chunkX: page.chunkX, chunkZ: page.chunkZ,
    tiles: encodeArray(page.tiles), canonicalHeights: encodeArray(page.canonicalHeights),
    fields: Object.fromEntries(Object.entries(page.fields).map(([name, field]) => [
      name, encodeArray(field.distances),
    ])),
    forestSamples: encodeTable(page.forestSamples), rockNodes: encodeTable(page.rockNodes),
  });
}

export function decodePreparedPlacement(record, request) {
  const raw = JSON.parse(record);
  const { chunkX, chunkZ, chunkSize: size, placementSamplingConfig: config } = request;
  if (raw.chunkX !== chunkX || raw.chunkZ !== chunkZ || !raw.fields ||
      Object.keys(raw.fields).length !== config.targets.length) throw new Error('Placement page identity mismatch.');
  const originX = chunkX * size, originZ = chunkZ * size;
  const tiles = decodeArray(raw.tiles, Uint8Array, size ** 2);
  const canonicalHeights = decodeArray(raw.canonicalHeights, Float64Array, (size + 1) ** 2);
  if (!canonicalHeights.every(Number.isFinite)) throw new Error('Invalid placement heights.');
  const fields = Object.fromEntries(config.targets.map(target => {
    const margin = Math.ceil(target.maxCells) + 1;
    const width = size + margin * 2;
    return [target.label, { size: width, margin, originX, originZ,
      distances: decodeArray(raw.fields[target.label], Float32Array, width ** 2) }];
  }));
  const forestSamples = decodeTable(raw.forestSamples), rockNodes = decodeTable(raw.rockNodes);
  if (Boolean(forestSamples) !== Boolean(config.ecology && config.ecology.trees.habitat?.enabled !== false) ||
      Boolean(rockNodes) !== Boolean(config.ecology)) throw new Error('Placement ecology coverage mismatch.');
  const arrayBytes = tiles.byteLength + canonicalHeights.byteLength +
    Object.values(fields).reduce((sum, field) => sum + field.distances.byteLength, 0) +
    [...sampleTableBuffers(forestSamples), ...sampleTableBuffers(rockNodes)]
      .reduce((sum, buffer) => sum + buffer.byteLength, 0);
  return { chunkX, chunkZ, originX, originZ, tiles, canonicalHeights, fields, forestSamples, rockNodes, arrayBytes };
}
