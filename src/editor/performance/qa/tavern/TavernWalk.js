import { PLAYER_MAX_DELTA_SECONDS } from '../../../player/playerConstants.js';
import { percentileSorted } from '../FrameProfiler.js';
import { reviewCamera, roomPoint } from './TavernCameras.js';

const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const angle = delta => Math.atan2(Math.sin(delta), Math.cos(delta));

export function tavernRoute(control, settings, variant) {
  if (!['control', 'closed', 'open', 'store', 'surfaces', 'joinery', 'frame'].includes(variant)) throw new Error('Invalid Marlne walk');
  const { town } = control;
  const { building, cameras, stops } = control.rooms.find(room => room.building.kind === 'tavern');
  const settlement = { cellX: town.centre.x / town.tileSize, cellZ: -town.centre.z / town.tileSize };
  const frame = { settlement, building, tileSize: town.tileSize };
  const path = stops.map(({ x, z }) => ({ x, z }));
  let lookout = cameras.reverse;
  if (variant === 'store') {
    const branch = settings.storePath.map(point => roomPoint(frame, point));
    if (gap(path.at(-2), branch[0]) > 1e-5) throw new Error('Storeroom aisle moved');
    path.splice(-2, 2, ...branch);
    lookout = reviewCamera(frame, { ...path.at(-1), y: building.pad }, settings.views.store.target,
      { eyeHeight: cameras.room.heightAboveGround, fovDegrees: cameras.room.fov });
  }
  return { variant, path, approach: cameras.approach, lookout, burgId: town.burgId };
}

function timing(values) {
  const sorted = values.sort((a, b) => a - b);
  return { frames: sorted.length, p50Ms: percentileSorted(sorted, 0.5), p95Ms: percentileSorted(sorted, 0.95),
    p99Ms: percentileSorted(sorted, 0.99), maxMs: sorted.at(-1), over33ms: sorted.filter(ms => ms > 1000 / 30).length,
    over50ms: sorted.filter(ms => ms > 50).length };
}

/** Turns at each waypoint. A blocked aisle must never turn into a teleport. */
export class TavernWalk {
  constructor(route, spec) {
    if (![spec.walkSpeed, spec.turnDegreesPerSecond, spec.stuckSeconds, spec.arrivalMetres, spec.holdSeconds]
      .every(n => Number.isFinite(n) && n > 0) || spec.arrivalMetres > spec.walkSpeed * PLAYER_MAX_DELTA_SECONDS) throw new Error('Invalid indoor walk settings');
    this.spec = spec;
    this.route = route;
    this.points = [...route.path, ...route.path.slice(0, -1).reverse()];
    if (route.path.length < 2 || this.points.some((p, i) => !Number.isFinite(p.x) || !Number.isFinite(p.z)
      || (i && gap(p, this.points[i - 1]) <= 2 * spec.arrivalMetres))) throw new Error('Invalid indoor route');
    this.index = 0;
    this.visits = [];
    this.pitch = route.approach.pitch;
    this.section = 'entry';
    this.moving = false;
    this.done = false;
  }

  fail(reason) {
    this.failure = reason;
    this.done = true;
  }

  update(position, yaw, timestamp) {
    if (this.done) return;
    const { arrivalMetres, turnDegreesPerSecond, walkSpeed, stuckSeconds, holdSeconds } = this.spec;
    const dt = Math.min(PLAYER_MAX_DELTA_SECONDS, (timestamp - (this.timestamp ?? timestamp)) / 1000);
    if (![position.x, position.z, yaw, timestamp, dt].every(Number.isFinite) || dt < 0) return this.fail('Invalid player sample');
    if (!this.previous && gap(position, this.points[0]) > arrivalMetres) return this.fail('Wrong spawn');
    if (this.previous && gap(position, this.previous) > walkSpeed * PLAYER_MAX_DELTA_SECONDS + 1e-5) {
      return this.fail('Discontinuous movement');
    }
    this.previous = { x: position.x, z: position.z };
    this.timestamp = timestamp;
    const middle = this.route.path.length - 1;
    if (gap(position, this.points[this.index]) <= arrivalMetres) {
      this.visits.push({ index: this.index, ...this.previous, timestamp });
      this.index++;
      this.lastProgress = timestamp;
      this.best = Infinity;
      if (this.index === this.points.length) {
        this.done = true;
        return;
      }
    }
    const target = this.points[this.index];
    const distance = gap(position, target);
    const inspect = this.index === middle + 1 && (this.holdStart == null || timestamp - this.holdStart < holdSeconds * 1000);
    const lookout = inspect ? this.route.lookout : null;
    const delta = angle((lookout?.yaw ?? Math.atan2(position.x - target.x, position.z - target.z)) - yaw);
    const turn = turnDegreesPerSecond * Math.PI / 180 * dt;
    const facing = Math.abs(delta) <= turn;
    const nextYaw = yaw + Math.max(-turn, Math.min(turn, delta));
    const pitchDelta = (lookout ?? this.route.approach).pitch - this.pitch;
    this.pitch += Math.max(-turn, Math.min(turn, pitchDelta));
    this.section = this.index <= 2 ? 'entry' : this.index <= middle ? 'inward'
      : this.index >= this.points.length - 2 ? 'exit' : 'outward';
    if (inspect && facing && Math.abs(pitchDelta) <= turn) {
      this.holdStart ??= timestamp;
      this.section = 'stationary';
    }
    const forward = facing && !inspect;
    if (!forward || distance < this.best - arrivalMetres) {
      this.best = distance;
      this.lastProgress = timestamp;
    } else if (timestamp - this.lastProgress > stuckSeconds * 1000) {
      return this.fail('Stalled before waypoint ' + this.index);
    }
    // Shorten only the last physics step before a turn. The character motor still resolves it.
    const speed = forward && dt > 0 ? Math.min(walkSpeed, distance / dt) : walkSpeed;
    return { yaw: nextYaw, forward, speed };
  }

  steer(player, terrainView, timestamp) {
    const { position, yaw, collision, grounded, enabled, harnessActive, running } = player.getStatus();
    if (!enabled || !harnessActive || running || !grounded || !collision.active || !collision.ready
      || collision.blocked || collision.stepped || collision.slopeConstrained) return this.fail('Lost ordinary walk or collision clearance');
    const step = this.update(terrainView.floatingOrigin.toCanonical(position.x, position.z), yaw, timestamp);
    if (!step) return;
    if (this.speed !== step.speed) {
      this.speed = step.speed;
      player.speedMode.pinSpeeds({ walkSpeed: step.speed });
    }
    if (this.moving !== step.forward) player.setHarnessKeys(step.forward ? ['KeyW'] : []);
    this.moving = step.forward;
    player.yaw = step.yaw;
    player.pitch = this.pitch;
    player.applyCameraState();
  }

  report(frames) {
    const sections = {};
    for (const { dt, player } of frames) {
      if (dt > 0 && player?.indoorSection) (sections[player.indoorSection] ??= []).push(dt);
    }
    const complete = this.visits.length === this.points.length && !this.failure;
    const worstErrorMetres = this.visits.reduce((max, visit) => Math.max(max, gap(visit, this.points[visit.index])), 0);
    return { variant: this.route.variant, worstErrorMetres, expectedVisits: this.points.length, visits: this.visits, complete,
      failure: this.failure ?? (complete ? null : 'Walk did not finish within the measurement budget'),
      sections: Object.fromEntries(Object.entries(sections).map(([name, values]) => [name, timing(values)])) };
  }
}
