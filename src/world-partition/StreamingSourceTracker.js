/**
 * Tracks independent streaming sources (player, camera, teleport, vehicle, path, editor)
 * with smoothed velocity, clamped acceleration, expiration, and clean visibility-restore resets.
 */

export const STREAMING_SOURCE_TYPE = Object.freeze({
  PLAYER: 'player',
  CAMERA: 'camera',
  TELEPORT: 'teleport',
  VEHICLE: 'vehicle',
  PATH: 'path',
  EDITOR: 'editor',
});

const DEFAULT_MAX_SPEED_MPS = 250;
const DEFAULT_MAX_ACCEL_MPS2 = 40;
const DEFAULT_VELOCITY_SMOOTHING = 0.35;

function finiteOr(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function clampMagnitude(x, z, maxMag) {
  const mag = Math.hypot(x, z);
  if (mag <= maxMag || mag <= 1e-9) return { x, z };
  const scale = maxMag / mag;
  return { x: x * scale, z: z * scale };
}

function normalize2d(x, z) {
  const len = Math.hypot(x, z);
  if (len <= 1e-9) return { x: 0, z: -1 };
  return { x: x / len, z: z / len };
}

export class StreamingSourceTracker {
  constructor({
    maxSpeedMps = DEFAULT_MAX_SPEED_MPS,
    maxAccelMps2 = DEFAULT_MAX_ACCEL_MPS2,
    velocitySmoothing = DEFAULT_VELOCITY_SMOOTHING,
    teleportJumpMeters = 256,
  } = {}) {
    this.maxSpeedMps = maxSpeedMps;
    this.maxAccelMps2 = maxAccelMps2;
    this.velocitySmoothing = velocitySmoothing;
    this.teleportJumpMeters = teleportJumpMeters;
    this.sources = new Map();
    this.revision = 0;
  }

  get size() {
    return this.sources.size;
  }

  get(id) {
    return this.sources.get(id) ?? null;
  }

  has(id) {
    return this.sources.has(id);
  }

  /**
   * Register or update a streaming source in canonical world coordinates.
   *
   * Camera sources (`type === 'camera'`) contribute visibility priority only and
   * default to `safetyRadius = 0` so third-person orbit cannot override the player's safety ring.
   */
  upsert(descriptor, now = performance.now()) {
    if (!descriptor || typeof descriptor.id !== 'string' || !descriptor.id) {
      throw new Error('Streaming source requires a non-empty string id.');
    }
    const type = descriptor.type ?? STREAMING_SOURCE_TYPE.PLAYER;
    const posX = finiteOr(descriptor.worldPosition?.x, 0);
    const posZ = finiteOr(descriptor.worldPosition?.z, 0);
    const prev = this.sources.get(descriptor.id);

    let vx = 0;
    let vz = 0;
    let ax = 0;
    let az = 0;

    if (descriptor.velocity && Number.isFinite(descriptor.velocity.x) && Number.isFinite(descriptor.velocity.z)) {
      const clamped = clampMagnitude(descriptor.velocity.x, descriptor.velocity.z, this.maxSpeedMps);
      vx = clamped.x;
      vz = clamped.z;
      if (descriptor.acceleration && Number.isFinite(descriptor.acceleration.x) && Number.isFinite(descriptor.acceleration.z)) {
        const clampedA = clampMagnitude(descriptor.acceleration.x, descriptor.acceleration.z, this.maxAccelMps2);
        ax = clampedA.x;
        az = clampedA.z;
      } else if (prev && Number.isFinite(prev.updatedAt) && now > prev.updatedAt) {
        const dt = Math.max(0.001, (now - prev.updatedAt) / 1000);
        const clampedA = clampMagnitude((vx - prev.velocity.x) / dt, (vz - prev.velocity.z) / dt, this.maxAccelMps2);
        ax = clampedA.x;
        az = clampedA.z;
      }
    } else if (prev && Number.isFinite(prev.updatedAt) && now > prev.updatedAt) {
      const dt = Math.max(0.001, (now - prev.updatedAt) / 1000);
      const dx = posX - prev.worldPosition.x;
      const dz = posZ - prev.worldPosition.z;
      const jump = Math.hypot(dx, dz);
      // Ignore instantaneous teleports / long background pauses when estimating velocity.
      if (jump <= Math.max(this.teleportJumpMeters, this.maxSpeedMps * dt) && dt <= 1.0) {
        const rawVx = dx / dt;
        const rawVz = dz / dt;
        const alpha = this.velocitySmoothing;
        const smoothVx = prev.velocity.x * (1 - alpha) + rawVx * alpha;
        const smoothVz = prev.velocity.z * (1 - alpha) + rawVz * alpha;
        const clampedV = clampMagnitude(smoothVx, smoothVz, this.maxSpeedMps);
        vx = clampedV.x;
        vz = clampedV.z;
        const clampedA = clampMagnitude((vx - prev.velocity.x) / dt, (vz - prev.velocity.z) / dt, this.maxAccelMps2);
        ax = clampedA.x;
        az = clampedA.z;
      }
    }

    const forward = descriptor.forward
      ? normalize2d(finiteOr(descriptor.forward.x, 0), finiteOr(descriptor.forward.z, -1))
      : (prev?.forward ?? { x: 0, z: -1 });

    const isCamera = type === STREAMING_SOURCE_TYPE.CAMERA;
    const isTeleport = type === STREAMING_SOURCE_TYPE.TELEPORT;

    const record = {
      id: descriptor.id,
      type,
      worldPosition: { x: posX, z: posZ },
      velocity: { x: vx, z: vz },
      acceleration: { x: ax, z: az },
      forward,
      activationRadius: finiteOr(descriptor.activationRadius, isCamera ? 0 : 2),
      safetyRadius: finiteOr(descriptor.safetyRadius, isCamera ? 0 : (isTeleport ? 1 : 2)),
      visibilityRadius: finiteOr(descriptor.visibilityRadius, isCamera ? 3 : 0),
      priority: finiteOr(descriptor.priority, isTeleport ? 2.0 : (isCamera ? 0.5 : 1.0)),
      expiresAt: Number.isFinite(descriptor.expiresAt) ? descriptor.expiresAt : null,
      waypoints: Array.isArray(descriptor.waypoints) ? descriptor.waypoints : null,
      updatedAt: now,
    };

    this.sources.set(descriptor.id, record);
    this.revision += 1;
    return record;
  }

  remove(id) {
    const deleted = this.sources.delete(id);
    if (deleted) this.revision += 1;
    return deleted;
  }

  /**
   * Remove expired temporary sources (e.g. finished teleports or timed path previews).
   */
  pruneExpired(now = performance.now()) {
    let removed = 0;
    for (const [id, source] of this.sources.entries()) {
      if (source.expiresAt !== null && now >= source.expiresAt) {
        this.sources.delete(id);
        removed += 1;
      }
    }
    if (removed > 0) this.revision += 1;
    return removed;
  }

  /**
   * Reset velocity & acceleration history across all sources (e.g. after Page Visibility
   * restore or major world cut) so stale position deltas cannot create false prefetch vectors.
   */
  resetMotionHistory(now = performance.now()) {
    for (const source of this.sources.values()) {
      source.velocity.x = 0;
      source.velocity.z = 0;
      source.acceleration.x = 0;
      source.acceleration.z = 0;
      source.updatedAt = now;
    }
    this.revision += 1;
  }

  list(now = performance.now()) {
    this.pruneExpired(now);
    return [...this.sources.values()];
  }

  clear() {
    this.sources.clear();
    this.revision += 1;
  }
}
