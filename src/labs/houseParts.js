import { paneFrames } from './paneFrames.js';

const OPEN_SKY = 255;
const attribute = (array, itemSize) => ({ array, itemSize, normalized: false });
const hasRelief = part => Boolean(part.uvs) && (
  (part.slot === 'roof' && part.relief === 'tiles') || (part.slot === 'wood' && part.relief === 'logs')
);

/** Write each shared draw directly into its final buffers. Single parts keep the library's arrays. */
function assemble(parts, tagged, panes) {
  const [first] = parts;
  const single = parts.length === 1;
  const count = parts.reduce((n, part) => n + part.positions.length / 3, 0);
  const position = single ? first.positions : new Float32Array(count * 3);
  const normal = single ? first.normals : new Float32Array(count * 3);
  const uv = single && first.uvs ? first.uvs : new Float32Array(count * 2);
  const color = !first.colors || single ? first.colors : new Float32Array(count * 3);
  const ao = new Float32Array(count);
  const mask = tagged ? new Float32Array(count) : null;
  const index = single ? first.indices : new Uint32Array(parts.reduce((n, part) => n + part.indices.length, 0));
  let vertex = 0, offset = 0;
  for (const part of parts) {
    const size = part.positions.length / 3;
    if (!single) {
      position.set(part.positions, vertex * 3);
      normal.set(part.normals, vertex * 3);
      if (part.uvs) uv.set(part.uvs, vertex * 2);
      if (color) color.set(part.colors, vertex * 3);
      for (const i of part.indices) index[offset++] = vertex + i;
    }
    if (mask && hasRelief(part)) mask.fill(1, vertex, vertex + size);
    for (let i = 0; i < size; i++) ao[vertex + i] = part.occlusion[i] / OPEN_SKY;
    vertex += size;
  }
  const frame = first.slot === 'recess' && panes?.windows.length
    ? paneFrames(position, normal, panes.windows, panes.kind, panes.seed) : null;
  return {
    slot: first.slot, index,
    attributes: {
      position: attribute(position, 3), normal: attribute(normal, 3), uv: attribute(uv, 2),
      ...(frame ? { paneFrame: attribute(frame, 4) } : {}),
      ...(mask ? { houseRelief: attribute(mask, 1) } : {}),
      ...(color ? { color: attribute(color, 3) } : {}),
      bakedAo: attribute(ao, 1),
    },
  };
}

export function houseParts({ parts }, panes = null) {
  const groups = new Map(), tagged = new Set();
  for (const part of parts) {
    if (hasRelief(part)) tagged.add(part.slot);
    const key = `${part.slot}:${Boolean(part.colors)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(part);
  }
  return Array.from(groups.values(), group => assemble(group, tagged.has(group[0].slot), panes));
}
