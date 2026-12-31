import { CROWN_SEED_ANGLE, decodeTreeShape, encodeTreeShape, TREE_ASYMMETRY_MAX } from './treeShapeCode.js';

const TAU = 2 * Math.PI;

// Only trees within one search radius of the owned square can cast competition into it.
export function createTreeCompetition(inventory, descriptor, span, settings, wind = [0, 0]) {
  const { radius } = settings;
  if (!(radius > 0 && radius <= span)) throw new RangeError('Tree competition must fit the manifest halo');
  const west = descriptor.chunkX * span, north = -descriptor.chunkZ * span;
  const stride = Math.ceil(span / radius) + 3;
  const buckets = new Map();
  const cell = (x, z) => Math.floor((x - west) / radius) + stride * Math.floor((north - z) / radius);
  for (const tree of inventory) {
    if (tree.ageClass === 'dead' || tree.x < west - radius || tree.x > west + span + radius
      || tree.z > north + radius || tree.z < north - span - radius) continue;
    const key = cell(tree.x, tree.z);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(tree);
  }
  const [windX, windZ] = wind;
  const windLength = Math.hypot(windX, windZ) || 1;
  return source => {
    if (source.ageClass === 'dead' || source.planted || !Number.isFinite(source.windSeed)) return source;
    const center = cell(source.x, source.z);
    let x = 0, z = 0, pressure = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const list = buckets.get(center + i + j * stride);
      if (!list) continue;
      for (const other of list) {
        const dx = source.x - other.x, dz = source.z - other.z;
        const d2 = dx * dx + dz * dz;
        if (d2 === 0 || d2 >= radius * radius) continue;
        const d = Math.sqrt(d2);
        const weight = (1 - d / radius) ** 2 * (other.crownScale ?? 1) * (other.heightScale ?? 1);
        x += dx / d * weight;
        z += dz / d * weight;
        pressure += weight;
      }
    }
    if (!pressure) return source;
    const exposure = settings.wind * pressure / (1 + pressure);
    x += windX / windLength * exposure;
    z += windZ / windLength * exposure;
    const length = Math.hypot(x, z);
    if (length < 1e-6) return source;
    const bias = Math.min(1, length / Math.max(1, pressure));
    const lean = settings.lean * bias / length;
    const result = { ...source, competitionLean: true, leanX: (source.leanX ?? 0) + x * lean, leanZ: (source.leanZ ?? 0) + z * lean };
    if (!source.speciesId?.startsWith('conifer')) {
      const shape = decodeTreeShape(source.shapeCode ?? 0);
      shape.asymmetry = Math.min(TREE_ASYMMETRY_MAX, shape.asymmetry + settings.asymmetry * bias);
      result.shapeCode = encodeTreeShape(shape);
      // The shader's local light direction rotates clockwise about Y in world XZ.
      if (decodeTreeShape(result.shapeCode).asymmetry > 0) {
        result.crownYaw = (source.windSeed * CROWN_SEED_ANGLE - Math.atan2(z, x) + TAU) % TAU;
      }
    }
    return Object.freeze(result);
  };
}
