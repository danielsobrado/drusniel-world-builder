/** The distinct buffers behind a bake's typed arrays, to move rather than copy out of a worker. */
export function batchBuffers(groups) {
  const buffers = new Set();
  for (const group of groups ?? []) {
    for (const field of Object.values(group)) if (ArrayBuffer.isView(field)) buffers.add(field.buffer);
  }
  return [...buffers];
}

/** Detailed meshes retain the original warm light for reversible emitter changes. */
export function frameGroupBytes(group) {
  let bytes = group.hearth ? group.fire.byteLength + (group.firePhase?.byteLength ?? 0) : 0;
  for (const field of Object.values(group)) if (ArrayBuffer.isView(field)) bytes += field.byteLength;
  return bytes;
}
