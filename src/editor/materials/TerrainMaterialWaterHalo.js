/** Copy the water channel from intersecting resident chunks without per-cell page lookup. */
export function captureTerrainWaterHalo({ originX, originZ, chunkSize, radius, pageAt }) {
  if (radius <= 0) return null;
  const minX = originX - radius, minZ = originZ - radius;
  const size = chunkSize + radius * 2;
  const maxX = minX + size, maxZ = minZ + size;
  const pixels = new Uint8Array(size * size);
  for (let cz = Math.floor(minZ / chunkSize); cz <= Math.floor((maxZ - 1) / chunkSize); cz++) {
    const baseZ = cz * chunkSize;
    const startZ = Math.max(minZ, baseZ), endZ = Math.min(maxZ, baseZ + chunkSize);
    for (let cx = Math.floor(minX / chunkSize); cx <= Math.floor((maxX - 1) / chunkSize); cx++) {
      const page = pageAt(cx, cz);
      if (!page) return null;
      const source = page.surfaceMaskPixels;
      const baseX = cx * chunkSize;
      const startX = Math.max(minX, baseX), endX = Math.min(maxX, baseX + chunkSize);
      const width = endX - startX;
      for (let z = startZ; z < endZ; z++) {
        let from = ((z - baseZ) * chunkSize + startX - baseX) * 4 + 2;
        let to = (z - minZ) * size + startX - minX;
        for (let x = 0; x < width; x++, from += 4, to++) pixels[to] = source[from];
      }
    }
  }
  return { pixels, size, radius };
}
