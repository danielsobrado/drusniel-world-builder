/** Rank globally aligned regions from the immutable elevation atlas. */
export function selectMountainRegions(source, elevations, { regionSizeMeters, automaticRegionCount, minimumRawHeight }) {
  const { width, height } = source.atlas;
  if (!Number.isSafeInteger(width * height) || width < 1 || height < 1
      || elevations.length !== width * height || !(regionSizeMeters > 0)
      || !Number.isSafeInteger(automaticRegionCount) || automaticRegionCount < 1) {
    throw new Error('Invalid mountain region selection input.');
  }
  const { bounds } = source;
  const metersPerCell = source.physical.widthMeters / bounds.widthCells;
  const minX = bounds.minCellX * metersPerCell;
  const minZ = bounds.minCellZ * metersPerCell;
  const stepX = bounds.widthCells * metersPerCell / width;
  const stepZ = bounds.heightCells * metersPerCell / height;
  const regions = new Map();
  for (let z = 0; z < height; z += 1) {
    const rz = Math.floor((minZ + (z + 0.5) * stepZ) / regionSizeMeters);
    for (let x = 0; x < width; x += 1) {
      const h = elevations[z * width + x];
      if (h < minimumRawHeight) continue;
      const rx = Math.floor((minX + (x + 0.5) * stepX) / regionSizeMeters);
      const key = `${rx}:${rz}`;
      const region = regions.get(key) ?? { x: rx, z: rz, peak: 0, count: 0 };
      region.peak = Math.max(region.peak, h);
      region.count += 1;
      regions.set(key, region);
    }
  }
  return [...regions.values()]
    .sort((a, b) => b.peak - a.peak || b.count - a.count || a.x - b.x || a.z - b.z)
    .slice(0, automaticRegionCount)
    .map(({ x, z }) => [x, z]);
}
