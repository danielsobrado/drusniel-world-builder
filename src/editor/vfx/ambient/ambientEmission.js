// P10 fixed-step demand and motion (09-effects, "Fixed-step demand and motion"):
// requests quantized to 30 Hz simulation ticks with a hashed phase, at most four missed
// ticks per update (older demand skipped and counted), and the closed-form particle path.
// Frame rate never changes which spawn ordinals exist.
import { realismHash } from '../../../render/realism/realismHash.js';

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Requests in tick k: floor((k+1)r/hz + φ) - floor(k·r/hz + φ). Sums telescope. */
export function requestsInTick(k, rate, phase, hz = 30) {
  return Math.floor((k + 1) * rate / hz + phase) - Math.floor(k * rate / hz + phase);
}

/** The per-anchor emission phase (P0 hash, purpose emission). */
export function emissionPhase(worldSeed, ownerId, rowId) {
  return realismHash(worldSeed, ownerId, rowId, 'emission', 0);
}

/**
 * Tick bookkeeping for one anchor. An anchor (re)activated at tick K starts at K: entering
 * a room or teleporting never repays a backlog.
 */
export class AnchorEmission {
  constructor({ ownerId, row, phase, startTick, hz = 30, maxCatchUpTicks = 4 }) {
    Object.assign(this, { ownerId, row, phase, hz, maxCatchUpTicks });
    this.startTick = startTick;
    this.nextTick = startTick;
    this.ordinal = 0;
    this.skippedTicks = 0;
  }

  /**
   * Advance to simulation time (seconds). Returns the spawn ordinals for the processed ticks.
   * Transient rows stop at their duration since start.
   */
  advance(simSeconds) {
    const current = Math.floor(simSeconds * this.hz);
    const last = this.row.duration === undefined ? current : Math.min(current, this.startTick + Math.round(this.row.duration * this.hz));
    if (last - this.nextTick > this.maxCatchUpTicks) {
      const skipTo = last - this.maxCatchUpTicks;
      for (let k = this.nextTick; k < skipTo; k += 1) this.ordinal += requestsInTick(k - this.startTick, this.row.rate, this.phase, this.hz);
      this.skippedTicks += skipTo - this.nextTick;
      this.nextTick = skipTo;
    }
    const spawns = [];
    for (; this.nextTick < last; this.nextTick += 1) {
      const n = requestsInTick(this.nextTick - this.startTick, this.row.rate, this.phase, this.hz);
      for (let i = 0; i < n; i += 1) spawns.push({ ordinal: this.ordinal++, tick: this.nextTick });
    }
    return spawns;
  }

  get finished() {
    return this.row.duration !== undefined && this.nextTick >= this.startTick + Math.round(this.row.duration * this.hz);
  }
}

/** Independent purpose lanes for one spawn ordinal. */
export function spawnLanes(worldSeed, ownerId, rowId, ordinal) {
  return {
    U0: realismHash(worldSeed, ownerId, rowId, 'angle', ordinal),
    U1: realismHash(worldSeed, ownerId, rowId, 'speed', ordinal),
  };
}

/**
 * Closed-form state at age a.
 * @param {{ p0: number[], row: object, U0: number, U1: number, windAtBirth: number[], age: number,
 *   distanceM: number, waterHeight?: (x: number, z: number) => number }} s
 */
export function particleState({ p0, row, U0, U1, windAtBirth, age, distanceM, waterHeight = null }) {
  const theta = 2 * Math.PI * U0;
  const speed = row.spread * Math.sqrt(U1);
  const vx = speed * Math.cos(theta);
  const vz = speed * Math.sin(theta);
  let p = [
    p0[0] + vx * age + row.wind * windAtBirth[0] * age,
    p0[1] + row.vy * age + 0.5 * row.g * age * age + row.wind * windAtBirth[1] * age,
    p0[2] + vz * age + row.wind * windAtBirth[2] * age,
  ];
  if (row.motion === 'firefly') {
    const wobble = a => [Math.sin(3 * a + theta), Math.sin(2 * a + theta), Math.cos(3 * a + theta)];
    const now = wobble(age);
    const birth = wobble(0);
    p = p.map((c, i) => c + 0.12 * (now[i] - birth[i]));
  }
  if (row.motion === 'water' && waterHeight) p[1] = waterHeight(p[0], p[2]);
  const t = Math.min(1, Math.max(0, age / row.life));
  return {
    position: p,
    angle: row.motion === 'leaf' ? theta + 2 * age : 0,
    diameter: row.size[0] + (row.size[1] - row.size[0]) * smooth(0, 1, t),
    alphaFactor: smooth(0, 0.1, t) * (1 - smooth(0.65, 1, t)) * (1 - smooth(0.75 * row.reach, row.reach, distanceM)),
    alive: age < row.life,
  };
}

/** Sand vortex replacement for the lateral path, with wind drift preserved. */
export function vortexOffset(theta, age, life) {
  const t = Math.min(1, Math.max(0, age / life));
  const radius = 0.3 + 0.6 * t;
  const angle = theta + 4 * age;
  return [radius * Math.cos(angle), 1.8 * t, radius * Math.sin(angle)];
}
