/** The distinct buffers behind a bake's typed arrays, to move rather than copy out of a worker. */
export function batchBuffers(groups) {
  const buffers = new Set();
  for (const group of groups ?? []) {
    for (const field of Object.values(group)) if (ArrayBuffer.isView(field)) buffers.add(field.buffer);
  }
  return [...buffers];
}
