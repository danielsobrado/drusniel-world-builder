/** Reuse the already encoded shape of the same source cell in row-major order. */
export function reuseTerrainShapeTexel(index, x, resolution, sourceIndex, buffers) {
  const { sourceIndices, heights, slopes, gradientsX, gradientsZ, curvatures, terrainShapePixels, farNormal } = buffers;
  const previous = x > 0 && sourceIndices[index - 1] === sourceIndex ? index - 1
    : index >= resolution && sourceIndices[index - resolution] === sourceIndex ? index - resolution : -1;
  if (previous < 0) return false;
  heights[index] = heights[previous];
  slopes[index] = slopes[previous];
  gradientsX[index] = gradientsX[previous];
  gradientsZ[index] = gradientsZ[previous];
  curvatures[index] = curvatures[previous];
  terrainShapePixels[index * 2] = terrainShapePixels[previous * 2];
  terrainShapePixels[index * 2 + 1] = terrainShapePixels[previous * 2 + 1];
  farNormal[index * 2] = farNormal[previous * 2];
  farNormal[index * 2 + 1] = farNormal[previous * 2 + 1];
  return true;
}
