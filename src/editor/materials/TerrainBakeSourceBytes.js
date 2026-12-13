/** Logical typed-array payload of a material bake snapshot. */
export function terrainBakeSourceBytes(source) {
  if (!source) return 0;
  let bytes = 0;
  for (const value of Object.values(source)) {
    if (ArrayBuffer.isView(value)) bytes += value.byteLength;
  }
  for (const value of Object.values(source.padded ?? {})) {
    if (ArrayBuffer.isView(value)) bytes += value.byteLength;
  }
  return bytes;
}
