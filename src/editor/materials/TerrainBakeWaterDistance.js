const DISTANCE_INFINITY = 1e9;
const SQRT_TWO = Math.SQRT2;

function distanceField(mask, size, skipUniform) {
  const distance = new Float32Array(size * size);
  let wetCount = 0;
  for (let index = 0; index < distance.length; index += 1) {
    const wet = mask[index] > 0;
    distance[index] = wet ? 0 : DISTANCE_INFINITY;
    if (skipUniform && wet) wetCount += 1;
  }
  if (skipUniform && (wetCount === 0 || wetCount === distance.length)) {
    return { distance, skippedRelaxationCells: distance.length * 2 };
  }
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = z * size + x;
      let value = distance[index];
      if (x > 0) value = Math.min(value, distance[index - 1] + 1);
      if (z > 0) value = Math.min(value, distance[index - size] + 1);
      if (x > 0 && z > 0) value = Math.min(value, distance[index - size - 1] + SQRT_TWO);
      if (x + 1 < size && z > 0) value = Math.min(value, distance[index - size + 1] + SQRT_TWO);
      distance[index] = value;
    }
  }
  for (let z = size - 1; z >= 0; z -= 1) {
    for (let x = size - 1; x >= 0; x -= 1) {
      const index = z * size + x;
      let value = distance[index];
      if (x + 1 < size) value = Math.min(value, distance[index + 1] + 1);
      if (z + 1 < size) value = Math.min(value, distance[index + size] + 1);
      if (x + 1 < size && z + 1 < size) value = Math.min(value, distance[index + size + 1] + SQRT_TWO);
      if (x > 0 && z + 1 < size) value = Math.min(value, distance[index + size - 1] + SQRT_TWO);
      distance[index] = value;
    }
  }
  return { distance, skippedRelaxationCells: 0 };
}

function localWaterMask(source, chunkSize) {
  const water = new Uint8Array(chunkSize * chunkSize);
  if (source.surfaceMaskPixels) {
    for (let index = 0; index < water.length; index += 1) {
      water[index] = source.surfaceMaskPixels[index * 4 + 2];
    }
  } else {
    const { pad, size, surfaceMaskPixels } = source.padded;
    for (let z = 0; z < chunkSize; z += 1) {
      let from = ((z + pad) * size + pad) * 4 + 2;
      for (let x = 0; x < chunkSize; x += 1, from += 4) {
        water[z * chunkSize + x] = surfaceMaskPixels[from];
      }
    }
  }
  return water;
}

export function waterDistanceSource(source, chunkSize, skipUniform = false) {
  if (source.waterHaloPixels instanceof Uint8Array
      && Number.isInteger(source.waterHaloRadius)
      && source.waterHaloRadius >= 0
      && source.waterHaloSize === chunkSize + source.waterHaloRadius * 2
      && source.waterHaloPixels.length === source.waterHaloSize ** 2) {
    return {
      ...distanceField(source.waterHaloPixels, source.waterHaloSize, skipUniform),
      size: source.waterHaloSize,
      radius: source.waterHaloRadius,
    };
  }
  return {
    ...distanceField(localWaterMask(source, chunkSize), chunkSize, skipUniform),
    size: chunkSize,
    radius: 0,
  };
}

