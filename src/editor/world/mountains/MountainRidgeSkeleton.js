const AXES = Object.freeze([[1, 0], [0, 1], [1, 1], [1, -1]]);
const MAX_NODES = 65_536;
const clamp01 = (value) => Math.max(0, Math.min(1, value));

export const DEFAULT_RIDGE_SKELETON = Object.freeze({
  nodeSpacingMeters: 1000,
  influenceRadiusMeters: 1800,
  minProminenceMeters: 25,
  minMountainness: 0.4,
  maxValleyness: 0.65,
  boostMeters: 260,
});

export function resolveRidgeSkeletonConfig(raw = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid mountain ridge skeleton configuration.');
  }
  const config = { ...DEFAULT_RIDGE_SKELETON };
  for (const key of Object.keys(config)) {
    if (raw[key] !== undefined) config[key] = raw[key];
    if (!Number.isFinite(config[key]) || config[key] < 0) {
      throw new Error(`Invalid ridgeSkeleton.${key}.`);
    }
  }
  if (config.nodeSpacingMeters < 128 || config.influenceRadiusMeters <= 0
      || config.influenceRadiusMeters > config.nodeSpacingMeters * 4
      || config.minProminenceMeters <= 0 || config.minMountainness > 1
      || config.maxValleyness > 1) {
    throw new Error('Invalid ridge skeleton spacing, radius, prominence or guidance threshold.');
  }
  return Object.freeze(config);
}

function distanceSquared(x, z, segment) {
  const dx = segment.bx - segment.ax;
  const dz = segment.bz - segment.az;
  const length = dx * dx + dz * dz;
  const t = length > 0 ? clamp01(((x - segment.ax) * dx + (z - segment.az) * dz) / length) : 0;
  const px = x - (segment.ax + t * dx);
  const pz = z - (segment.az + t * dz);
  return px * px + pz * pz;
}

/** Extract locally relevant crest links from a globally aligned Azgaar elevation lattice. */
export function buildMountainRidgeSkeleton({ minX, minZ, maxX, maxZ, sample, config }) {
  const step = config.nodeSpacingMeters;
  const radius = config.influenceRadiusMeters;
  const minIX = Math.floor((minX - radius) / step) - 1;
  const minIZ = Math.floor((minZ - radius) / step) - 1;
  const maxIX = Math.ceil((maxX + radius) / step) + 1;
  const maxIZ = Math.ceil((maxZ + radius) / step) + 1;
  const count = (maxIX - minIX + 1) * (maxIZ - minIZ + 1);
  if (![minIX, minIZ, maxIX, maxIZ].every(Number.isSafeInteger)
      || !Number.isSafeInteger(count) || count < 1 || count > MAX_NODES
      || !(maxX > minX && maxZ > minZ)) {
    throw new Error('Invalid or oversized mountain ridge skeleton bounds.');
  }
  const samples = new Map();
  const nodes = new Map();
  const segments = [];
  const buckets = new Map();
  const key = (ix, iz) => `${ix}:${iz}`;
  const nodeSample = (ix, iz) => {
    const id = key(ix, iz);
    if (!samples.has(id)) samples.set(id, sample(ix * step, iz * step));
    return samples.get(id);
  };
  const suitable = (point) => point?.land && Number.isFinite(point.elevation)
    && point.mountainness >= config.minMountainness && point.valleyness <= config.maxValleyness;

  for (let iz = minIZ; iz <= maxIZ; iz += 1) {
    for (let ix = minIX; ix <= maxIX; ix += 1) {
      const center = nodeSample(ix, iz);
      if (!suitable(center)) continue;
      let prominence = 0;
      for (const [dx, dz] of AXES) {
        const a = nodeSample(ix - dx, iz - dz);
        const b = nodeSample(ix + dx, iz + dz);
        if (!a?.land || !b?.land || !Number.isFinite(a.elevation) || !Number.isFinite(b.elevation)) continue;
        const crossRidge = center.elevation - (a.elevation + b.elevation) * 0.5;
        if (center.elevation >= Math.max(a.elevation, b.elevation) - config.minProminenceMeters * 0.5) {
          prominence = Math.max(prominence, crossRidge);
        }
      }
      if (prominence < config.minProminenceMeters) continue;
      const strength = clamp01(prominence / (config.minProminenceMeters * 2)) * clamp01(center.mountainness);
      nodes.set(key(ix, iz), { ix, iz, elevation: center.elevation, strength });
    }
  }

  function addSegment(a, b) {
    const segment = {
      ax: a.ix * step, az: a.iz * step, bx: b.ix * step, bz: b.iz * step,
      strength: Math.min(a.strength, b.strength),
    };
    segments.push(segment);
    const left = Math.floor((Math.min(segment.ax, segment.bx) - radius) / step);
    const right = Math.floor((Math.max(segment.ax, segment.bx) + radius) / step);
    const top = Math.floor((Math.min(segment.az, segment.bz) - radius) / step);
    const bottom = Math.floor((Math.max(segment.az, segment.bz) + radius) / step);
    for (let iz = top; iz <= bottom; iz += 1) {
      for (let ix = left; ix <= right; ix += 1) {
        const id = key(ix, iz);
        let bucket = buckets.get(id);
        if (!bucket) buckets.set(id, bucket = []);
        bucket.push(segment);
      }
    }
  }

  let linkCount = 0;
  for (const node of nodes.values()) {
    addSegment(node, node);
    for (const [dx, dz] of AXES) {
      const neighbor = nodes.get(key(node.ix + dx, node.iz + dz));
      if (!neighbor) continue;
      const middle = sample((node.ix + dx * 0.5) * step, (node.iz + dz * 0.5) * step);
      if (!suitable(middle) || middle.elevation < Math.min(node.elevation, neighbor.elevation) - config.minProminenceMeters) continue;
      addSegment(node, neighbor);
      linkCount += 1;
    }
  }

  return {
    nodeCount: nodes.size,
    linkCount,
    sampleBoost(x, z) {
      const bucket = buckets.get(key(Math.floor(x / step), Math.floor(z / step)));
      if (!bucket) return 0;
      let boost = 0;
      for (const segment of bucket) {
        const squared = distanceSquared(x, z, segment);
        if (squared >= radius * radius) continue;
        const t = 1 - Math.sqrt(squared) / radius;
        boost = Math.max(boost, t * t * (3 - 2 * t) * segment.strength);
      }
      return boost * config.boostMeters;
    },
  };
}
