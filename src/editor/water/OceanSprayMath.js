const MAX_CATCHUP_STEPS = 2;
const GRAVITY = 9.81;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function sprayRandom(x, z, tick, lane = 0) {
  let h = Math.imul(x | 0, 0x9e3779b1) ^ Math.imul(z | 0, 0x85ebca77)
    ^ Math.imul(tick | 0, 0xc2b2ae3d) ^ Math.imul(lane | 0, 0x27d4eb2f);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Fixed water-clock ticks, with bounded catch-up and explicit discontinuity reset. */
export function sprayTicks(previous, now, settings) {
  if (!Number.isFinite(now)) return { reset: true, ticks: [] };
  const last = Math.floor(previous * settings.updateHz + 1e-8);
  const current = Math.floor(now * settings.updateHz + 1e-8);
  if (!Number.isFinite(previous) || now < previous || now - previous > settings.maxGapSeconds) {
    return { reset: true, ticks: [] };
  }
  const ticks = [];
  for (let tick = Math.max(last + 1, current - MAX_CATCHUP_STEPS + 1); tick <= current; tick++) ticks.push(tick);
  return { reset: false, ticks };
}

/** World-aligned cell candidates; deterministic jitter within each cell, no per-cell history. */
export function sprayProbes(x, z, tick, settings) {
  const size = settings.cellMeters;
  const radius = Math.ceil(settings.radiusMeters / size);
  const side = 2 * radius + 1, count = side * side;
  const cx = Math.floor(x / size), cz = Math.floor(z / size);
  const offset = Math.floor(sprayRandom(cx, cz, tick) * count);
  const result = [];
  // A consecutive permutation with a coprime stride covers the square without duplicates.
  const stride = side + 1;
  for (let i = 0; i < Math.min(settings.probesPerStep, count); i++) {
    const index = (offset + i * stride) % count;
    const gx = cx + index % side - radius, gz = cz + Math.floor(index / side) - radius;
    const px = (gx + 0.2 + 0.6 * sprayRandom(gx, gz, tick, 1)) * size;
    const pz = (gz + 0.2 + 0.6 * sprayRandom(gx, gz, tick, 2)) * size;
    if (Math.hypot(px - x, pz - z) <= settings.radiusMeters) result.push({ x: px, z: pz, gx, gz, tick });
  }
  return result;
}

/** A local crest passage, not a random emitter on flat water. */
export function sprayCrestIntensity(previous, crest, next, storm, settings) {
  if (storm < settings.minimumStorm || crest < settings.minimumCrest || crest <= previous || crest < next) return 0;
  return clamp((crest - settings.minimumCrest) / (1 - settings.minimumCrest), 0, 1)
    * clamp((storm - settings.minimumStorm) / (1 - settings.minimumStorm), 0, 1);
}

export function oceanSprayParticle(event, index, mist, settings) {
  const rand = lane => sprayRandom(event.gx, event.gz, event.tick, index * 8 + lane + 10);
  const angle = event.windDirection;
  const along = Math.cos(angle), across = Math.sin(angle);
  const speed = event.windSpeed * settings.windDriftFraction;
  const forward = speed * (0.65 + rand(0) * 0.7) + event.intensity;
  const side = (rand(1) - 0.5) * (mist ? 1.4 : 2.4);
  const vy = mist ? 0.3 + rand(2) * 0.6 : 1.2 + rand(2) * 2.8 * event.intensity;
  const gravity = mist ? 0.04 : 1;
  const ballisticLife = 2 * vy / GRAVITY;
  const life = mist ? 1.1 + rand(3) * 1.2 : clamp(ballisticLife * (0.8 + rand(3) * 0.2), 0.12, 0.9);
  return {
    x: event.x - across * (rand(4) - 0.5) * 1.5,
    z: event.z + along * (rand(4) - 0.5) * 1.5,
    y: event.y + 0.05, birth: event.time, mist, gravity,
    vx: along * forward - across * side, vz: across * forward + along * side, vy,
    life, size: mist ? 0.16 + rand(5) * 0.28 : 0.025 + rand(5) * 0.065,
    opacity: mist ? 0.06 + 0.12 * event.intensity : 0.3 + 0.5 * event.intensity,
  };
}
