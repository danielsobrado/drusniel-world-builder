/** Lowest and highest corner of all positions. */
function boundsOf(parts) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const { attributes: { position: { array } } } of parts) {
    for (let index = 0; index < array.length; index += 1) {
      const axis = index % 3, value = array[index];
      if (value < min[axis]) min[axis] = value;
      if (value > max[axis]) max[axis] = value;
    }
  }
  return { min, max };
}

/** The buffers behind some parts, each once: they are what is transferred, stored and counted. */
export function partBuffers(parts) {
  const buffers = new Set();
  for (const { attributes, index } of parts) {
    for (const { array } of Object.values(attributes)) buffers.add(array.buffer);
    if (index) buffers.add(index.buffer);
  }
  return buffers;
}

/** Parts as a `LabMesh` (contract.d.ts), measured. The arrays are kept as they are. */
export function createLabMesh(level, parts) {
  return {
    level,
    parts,
    bounds: boundsOf(parts),
    triangles: parts.reduce((sum, { attributes, index }) => sum + (index?.length ?? attributes.position.array.length / 3) / 3, 0),
    bytes: [...partBuffers(parts)].reduce((sum, { byteLength }) => sum + byteLength, 0),
  };
}
