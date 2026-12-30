/** Rows of 32-bit words, each row once: where every row went, and which rows were first. */
export function uniqueRows(words, width) {
  const rows = words.length / width, slots = new Int32Array(2 ** Math.ceil(Math.log2(Math.max(2, rows * 2)))).fill(-1), mask = slots.length - 1;
  const index = new Uint32Array(rows), first = new Uint32Array(rows);
  let count = 0;
  for (let row = 0; row < rows; row += 1) {
    const at = row * width;
    let hash = 2166136261;
    for (let word = 0; word < width; word += 1) { hash = Math.imul(hash ^ words[at + word], 16777619); hash ^= hash >>> 15; }
    let slot = hash & mask;
    for (; slots[slot] >= 0; slot = (slot + 1) & mask) {
      const other = first[slots[slot]] * width;
      let same = true;
      for (let word = 0; same && word < width; word += 1) same = words[other + word] === words[at + word];
      if (same) break;
    }
    if (slots[slot] < 0) { slots[slot] = count; first[count] = row; count += 1; }
    index[row] = slots[slot];
  }
  return { index, first: first.subarray(0, count) };
}

const vertexCount = ({ attributes }) => attributes.position.array.length / 3;
const corners = (part) => part.index?.length ?? vertexCount(part);
const indexBytes = (count, vertices) => count * (vertices > 65536 ? 4 : 2);

/** One part's vertices as rows of words, each attribute's floats bit for bit. */
function exactRows(part) {
  const attributes = Object.values(part.attributes), count = vertexCount(part);
  const views = attributes.map(({ array, itemSize }) => {
    // Bytes and shorts become a word each: only equality matters here.
    const words = array instanceof Float32Array ? new Uint32Array(array.buffer, array.byteOffset, array.length) : Uint32Array.from(array);
    return { words, itemSize };
  });
  const width = views.reduce((sum, { itemSize }) => sum + itemSize, 0), rows = new Uint32Array(count * width);
  let offset = 0;
  for (const { words, itemSize } of views) {
    for (let vertex = 0; vertex < count; vertex += 1) for (let item = 0; item < itemSize; item += 1) rows[vertex * width + offset + item] = words[vertex * itemSize + item];
    offset += itemSize;
  }
  return { rows, width };
}

/** 16 bits across a part's own range. */
function quantised({ array, itemSize }, { low, high } = {}) {
  const least = low ?? Array(itemSize).fill(Infinity), most = high ?? Array(itemSize).fill(-Infinity);
  if (!low) for (let at = 0; at < array.length; at += 1) { const item = at % itemSize; least[item] = Math.min(least[item], array[at]); most[item] = Math.max(most[item], array[at]); }
  return Uint16Array.from(array, (value, at) => { const item = at % itemSize, span = most[item] - least[item]; return span > 0 ? Math.round((value - least[item]) / span * 65535) : 0; });
}

function octahedral({ array }) {
  const packed = new Uint16Array(array.length / 3 * 2);
  for (let vertex = 0; vertex < array.length / 3; vertex += 1) {
    const [x, y, z] = [array[vertex * 3], array[vertex * 3 + 1], array[vertex * 3 + 2]], sum = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
    let [u, v] = [x / sum, y / sum];
    if (z < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
    packed[vertex * 2] = Math.round((u * 0.5 + 0.5) * 65535);
    packed[vertex * 2 + 1] = Math.round((v * 0.5 + 0.5) * 65535);
  }
  return packed;
}

/** The record that PR 30 of the house styles and towns plan describes: position, octahedral normal, uv and colour in 16 bits, shade in 8. */
const PACKED = Object.freeze({
  position: { pack: quantised, items: 3 }, normal: { pack: octahedral, items: 2 }, uv: { pack: quantised, items: 2 },
  color: { pack: (attribute) => quantised(attribute, { low: [0, 0, 0], high: Array(3).fill(attribute.array.reduce((most, value) => Math.max(most, value), 0)) }), items: 3 },
  bakedAo: { pack: ({ array }) => Uint8Array.from(array, (value) => Math.round(Math.min(1, Math.max(0, value)) * 255)), items: 1 },
});

/** @returns {Uint8Array[]} one part as columns: its attributes, welded after packing, then its index */
export function packPart(part) {
  const count = vertexCount(part);
  const columns = Object.entries(part.attributes).map(([name, attribute]) => {
    const kind = PACKED[name];
    if (!kind) throw new Error(`No packed form for the attribute ${name}.`);
    return { data: kind.pack(attribute), items: kind.items };
  });
  const width = columns.reduce((sum, { items }) => sum + items, 0), rows = new Uint32Array(count * width);
  let offset = 0;
  for (const { data, items } of columns) {
    for (let vertex = 0; vertex < count; vertex += 1) for (let item = 0; item < items; item += 1) rows[vertex * width + offset + item] = data[vertex * items + item];
    offset += items;
  }
  const { index: seen, first } = uniqueRows(rows, width);
  const order = part.index ? Uint32Array.from(part.index, (vertex) => seen[vertex]) : seen;
  const kept = columns.map(({ data, items }) => {
    const column = new data.constructor(first.length * items);
    first.forEach((vertex, at) => { for (let item = 0; item < items; item += 1) column[at * items + item] = data[vertex * items + item]; });
    return column;
  });
  return [...kept, first.length > 65536 ? order : Uint16Array.from(order)].map((column) => new Uint8Array(column.buffer, column.byteOffset, column.byteLength));
}

/**
 * What one tier of a pooled mesh weighs: as it is in memory, welded with nothing rounded, and packed.
 * `raw` and `packed` are the bytes themselves, for whoever compresses them.
 */
export function tierSizes(parts) {
  const sizes = { parts: parts.length, triangles: 0, vertices: 0, bytes: 0, weldedVertices: 0, weldedBytes: 0, packedBytes: 0, raw: [], packed: [] };
  for (const part of parts) {
    const count = vertexCount(part), arrays = [...Object.values(part.attributes).map(({ array }) => array), ...(part.index ? [part.index] : [])];
    const { rows, width } = exactRows(part), { first } = uniqueRows(rows, width);
    const packed = packPart(part);
    sizes.triangles += corners(part) / 3;
    sizes.vertices += count;
    sizes.bytes += arrays.reduce((sum, array) => sum + array.byteLength, 0);
    sizes.weldedVertices += first.length;
    sizes.weldedBytes += Object.values(part.attributes).reduce((sum, { array }) => sum + array.byteLength / count * first.length, 0) + indexBytes(corners(part), first.length);
    sizes.packedBytes += packed.reduce((sum, { byteLength }) => sum + byteLength, 0);
    sizes.raw.push(...arrays.map((array) => new Uint8Array(array.buffer, array.byteOffset, array.byteLength)));
    sizes.packed.push(...packed);
  }
  return sizes;
}
