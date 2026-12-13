/** Resolve resident neighbours once per synchronous padded-source capture. */
export function createTerrainBakeNeighborResolver({ page, chunkSize, pad, pageAt }) {
  const chunkX = Math.floor(page.originX / chunkSize);
  const chunkZ = Math.floor(page.originZ / chunkSize);
  const min = Math.floor(-pad / chunkSize);
  const max = Math.floor((chunkSize + pad) / chunkSize);
  const width = max - min + 1;
  const pages = new Array(width * width);
  const resolved = new Array(width * width);
  const index = (x, z) => (z - min) * width + x - min;
  pages[index(0, 0)] = page;
  const lookup = (dx, dz) => {
    const i = index(dx, dz);
    if (pages[i] === undefined) pages[i] = pageAt?.(chunkX + dx, chunkZ + dz) ?? null;
    return pages[i];
  };
  return (lx, lz) => {
    const ox = Math.floor(lx / chunkSize), oz = Math.floor(lz / chunkSize);
    const i = index(ox, oz);
    let region = resolved[i];
    if (!region) {
      let dx = ox, dz = oz;
      let from = lookup(dx, dz);
      if (!from) { dz = 0; from = lookup(dx, dz); }
      if (!from) { dx = 0; dz = oz; from = lookup(dx, dz); }
      if (!from) { dx = 0; dz = 0; from = page; }
      region = resolved[i] = { from, offsetX: dx * chunkSize, offsetZ: dz * chunkSize };
    }
    return { from: region.from, x: lx - region.offsetX, z: lz - region.offsetZ };
  };
}
