import { CacheCorruptionError, CacheValidationError } from '../cache/DerivedCacheErrors.js';
import { ARTIFACT_TYPE } from '../cache/DerivedCacheKey.js';

const MAGIC = 0x4c4d5348; // "LMSH"
const ALIGN = 8;
const ARRAYS = Object.freeze({ Float32Array, Uint8Array, Uint16Array, Uint32Array });
const aligned = (offset) => Math.ceil(offset / ALIGN) * ALIGN;

/** The bytes of some rows by their place in a row, the first byte of every row first: bytes alike stand together for gzip. */
function byPlace(bytes, stride) {
  const out = new Uint8Array(bytes.length), rows = bytes.length / stride;
  for (let place = 0, at = 0; place < stride; place += 1) for (let row = 0, from = place; row < rows; row += 1, from += stride) out[at++] = bytes[from];
  return out;
}

function byRow(bytes, stride) {
  const out = new Uint8Array(bytes.length), rows = bytes.length / stride;
  for (let place = 0, at = 0; place < stride; place += 1) for (let row = 0, to = place; row < rows; row += 1, to += stride) out[to] = bytes[at++];
  return out;
}

function narrow(numbers) {
  const most = numbers.reduce((sum, value) => Math.max(sum, value), 0);
  return most < 256 ? Uint8Array.from(numbers) : most < 65536 ? Uint16Array.from(numbers) : numbers;
}

/**
 * An array as each of its different rows once, and for every row how far back it stands among those seen so far. Rows are
 * compared by their bits, so the array comes back exactly. A house repeats most of its corners: with this, gzip needs
 * about 30% less for it. Null where it saves nothing.
 */
function withoutRepeats(array, width) {
  if (!(array instanceof Float32Array) || array.length === 0) return null;
  const words = new Uint32Array(array.buffer, array.byteOffset, array.length), rows = words.length / width;
  const slots = new Int32Array(2 ** Math.ceil(Math.log2(rows * 2 + 1))).fill(-1), mask = slots.length - 1;
  const back = new Uint32Array(rows), unique = new Uint32Array(words.length);
  let count = 0;
  for (let row = 0; row < rows; row += 1) {
    const at = row * width;
    let hash = 2166136261;
    for (let word = 0; word < width; word += 1) { hash = Math.imul(hash ^ words[at + word], 16777619); hash ^= hash >>> 15; }
    let slot = hash & mask;
    for (; slots[slot] >= 0; slot = (slot + 1) & mask) {
      const other = slots[slot] * width;
      let word = 0;
      while (word < width && unique[other + word] === words[at + word]) word += 1;
      if (word === width) break;
    }
    back[row] = slots[slot] < 0 ? 0 : count - slots[slot];
    if (slots[slot] < 0) {
      slots[slot] = count;
      for (let word = 0; word < width; word += 1) unique[count * width + word] = words[at + word];
      count += 1;
    }
  }
  const where = narrow(back), bytes = count * width * 4;
  return bytes + where.byteLength < array.byteLength ? { found: byPlace(new Uint8Array(unique.buffer, 0, bytes), width * 4), where } : null;
}

function withRepeats(found, where, width) {
  const rows = new Uint32Array(byRow(found, width * 4).buffer), array = new Float32Array(where.length * width), words = new Uint32Array(array.buffer);
  for (let row = 0, at = 0, seen = 0; row < where.length; row += 1) {
    const from = (where[row] === 0 ? seen++ : seen - where[row]) * width;
    for (let word = 0; word < width; word += 1, at += 1) words[at] = rows[from + word];
  }
  return array;
}

/** What the header says of an array: its type and length, or the bytes of its rows and what says where they stand. The bytes follow in the same order. */
function describe(array, width, sections) {
  const type = array?.constructor.name;
  if (!Object.hasOwn(ARRAYS, type)) throw new CacheValidationError(`A lab mesh cannot hold ${type ?? 'nothing'} as an array.`);
  const short = withoutRepeats(array, width);
  if (!short) {
    sections.push(array);
    return [type, array.length];
  }
  sections.push(short.found, short.where);
  return [type, short.found.length, short.where.constructor.name, short.where.length];
}

function headerOf(meshes, sections) {
  return meshes.map(({ parts, ...mesh }) => ({
    ...mesh,
    parts: parts.map(({ slot, attributes, index }) => ({
      slot,
      attributes: Object.entries(attributes).map(([name, { array, itemSize, normalized }]) => [name, itemSize, normalized, ...describe(array, itemSize, sections)]),
      index: index && describe(index, 1, sections),
    })),
  }));
}

/**
 * The meshes of one build as bytes and back, bit for bit. Every array gets a buffer of its own when read, so any of them
 * can be transferred or let go of alone.
 */
export const LabMeshCodec = Object.freeze({
  artifactType: ARTIFACT_TYPE.LAB_MESH,

  estimateBytes: (meshes) => meshes.reduce((sum, { bytes }) => sum + bytes, 0),

  encode(meshes) {
    if (!Array.isArray(meshes) || meshes.length === 0) throw new CacheValidationError('There is no lab mesh to encode.');
    const sections = [], header = new TextEncoder().encode(JSON.stringify(headerOf(meshes, sections)));
    let end = aligned(8 + header.byteLength);
    const offsets = sections.map(({ byteLength }) => { const start = end; end = aligned(start + byteLength); return start; });
    const out = new Uint8Array(end), view = new DataView(out.buffer);
    view.setUint32(0, MAGIC, true);
    view.setUint32(4, header.byteLength, true);
    out.set(header, 8);
    sections.forEach((array, index) => out.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), offsets[index]));
    return out;
  },

  decode(payload) {
    if (!(payload instanceof Uint8Array) || payload.byteLength < 8) throw new CacheCorruptionError('Lab mesh payload is truncated.');
    const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength), length = view.getUint32(4, true);
    if (view.getUint32(0, true) !== MAGIC || 8 + length > payload.byteLength) throw new CacheCorruptionError('Lab mesh payload has no valid header.');
    let header;
    try {
      header = JSON.parse(new TextDecoder().decode(payload.subarray(8, 8 + length)));
    } catch (error) {
      throw new CacheCorruptionError('Lab mesh header is corrupt.', { cause: error });
    }
    if (!Array.isArray(header) || header.length === 0) throw new CacheCorruptionError('Lab mesh header is empty.');
    let offset = aligned(8 + length);
    const next = (type, count) => {
      const Type = Object.hasOwn(ARRAYS, type) ? ARRAYS[type] : null, bytes = Type && count * Type.BYTES_PER_ELEMENT;
      if (!Number.isSafeInteger(bytes) || bytes < 0 || offset + bytes > payload.byteLength) throw new CacheCorruptionError('A lab mesh array is out of bounds.');
      const array = new Type(payload.slice(offset, offset + bytes).buffer);
      offset = aligned(offset + bytes);
      return array;
    };
    const read = ([type, count, places, rows], width) => (places ? withRepeats(next('Uint8Array', count), next(places, rows), width) : next(type, count));
    return header.map(({ parts, ...mesh }) => ({
      ...mesh,
      parts: parts.map(({ slot, attributes, index }) => ({
        slot,
        attributes: Object.fromEntries(attributes.map(([name, itemSize, normalized, ...array]) => [name, { array: read(array, itemSize), itemSize, normalized }])),
        index: index && read(index, 1),
      })),
    }));
  },
});
