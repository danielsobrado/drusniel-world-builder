export const LIGHT = 1, TINT = 2, SPLIT = 3;
export const HEARTH_BIT = 128;
export const POWER_MASK = HEARTH_BIT - 1;
export const BYTE = 256;

/** An exact float32 integer holds a 16-bit source fraction and an 8-bit direction component. */
export function writeLightRun(data, offset, fire, sky, fractions, direction) {
  const start = offset * 4;
  let at = start;
  for (let i = 0, v = 0; i < sky.length; i += 4, v += 3) {
    data[at++] = fire[v];
    data[at++] = fire[v + 1];
    data[at++] = fire[v + 2];
    data[at++] = sky[i] + BYTE * (sky[i + 1] + BYTE * sky[i + 2]);
  }
  if (!fractions) return;
  for (let i = 0, v = 0; i < sky.length; i += 4, v += 3) {
    for (let c = 0; c < 3; c++) data[at++] = fractions[v + c] * BYTE + (direction?.[i + c] ?? HEARTH_BIT);
    const encoded = direction?.[i + 3] ?? 0;
    data[at++] = (encoded & POWER_MASK) / POWER_MASK * (encoded & HEARTH_BIT ? -1 : 1);
  }
}

export function markLightLayers(texture, used, layerSize) {
  const layers = Math.ceil(used / layerSize);
  texture.clearLayerUpdates();
  for (let i = 0; i < layers; i++) texture.addLayerUpdate(i);
  if (layers) texture.needsUpdate = true;
  return layers * layerSize * 4 * Float32Array.BYTES_PER_ELEMENT;
}
