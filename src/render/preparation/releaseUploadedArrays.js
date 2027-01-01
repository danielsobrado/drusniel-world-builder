/** The bytes an attribute takes on the graphics card, also once its own copy is released. */
export const attributeBytes = ({ array, count, itemSize }) => count * itemSize * array.BYTES_PER_ELEMENT;

/**
 * Frees the copies in main memory of attributes that the graphics card holds and nobody reads or
 * changes again. An attribute that is not uploaded yet keeps its copy. The type stays, which is
 * what three.js derives vertex layouts from.
 */
export function releaseUploadedArrays(renderer, attributes) {
  const { backend } = renderer ?? {};
  if (!backend?.isWebGPUBackend) return 0;
  let bytes = 0;
  for (const attribute of attributes) {
    if (!attribute.array.length || !backend.has(attribute) || !backend.get(attribute).buffer) continue;
    bytes += attribute.array.byteLength;
    attribute.array = new attribute.array.constructor(0);
  }
  return bytes;
}
