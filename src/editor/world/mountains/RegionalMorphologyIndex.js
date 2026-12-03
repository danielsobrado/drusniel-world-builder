const EMPTY = Object.freeze([]);

/** A tile touches at most four buckets; order within buckets is canonical. */
export class RegionalMorphologyIndex {
  constructor(regions) {
    this.regions = regions;
    this.rows = new Map();
    this.bucketSize = regions.reduce((size, region) =>
      Math.max(size, region.maxX - region.originX, region.maxZ - region.originZ), 1);
    this.indexable = Number.isFinite(this.bucketSize);
    if (!this.indexable) return;
    for (const region of regions) {
      const minX = Math.floor(region.originX / this.bucketSize);
      const maxX = Math.floor(region.maxX / this.bucketSize);
      const minZ = Math.floor(region.originZ / this.bucketSize);
      const maxZ = Math.floor(region.maxZ / this.bucketSize);
      if (![minX, maxX, minZ, maxZ].every(Number.isSafeInteger)) {
        this.rows.clear();
        this.indexable = false;
        return;
      }
      for (let z = minZ; z <= maxZ; z += 1) {
        let row = this.rows.get(z);
        if (!row) this.rows.set(z, row = new Map());
        for (let x = minX; x <= maxX; x += 1) {
          let bucket = row.get(x);
          if (!bucket) row.set(x, bucket = []);
          bucket.push(region);
        }
      }
    }
  }

  candidates(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return EMPTY;
    if (!this.indexable) return this.regions;
    return this.rows.get(Math.floor(z / this.bucketSize))?.get(Math.floor(x / this.bucketSize)) ?? EMPTY;
  }
}
