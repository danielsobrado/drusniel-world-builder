/**
 * One storm value S ∈ [0, 1] that every weather consumer reads, eased so the
 * weather builds and breaks like a front instead of cutting between modes
 * (docs/plans/weather/storm-weather-plan-2026-12-22.md §2). Pure: no three.js.
 *
 * Levels are keys on S: clear 0, light 0.25, moderate 0.5, heavy 0.75, storm 1.
 * Channels lag S in the order cloud → wind → precipitation, so the sky darkens
 * before the first drop and clears last.
 */
import { PRECIP_START } from './stormCurves.js';

/** Approach time constant (s) and rate limits (S per second) of §2.2. */
const APPROACH_TAU = 8;
const RISE_RATE = 1 / 90;
const FALL_RATE = 1 / 150;
const CLOUD_TAU = 20;
const WIND_TAU = 12;
const PRECIP_TAU = 10;
const CHANNEL_EPSILON = 1e-3;

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const smoothstep = (edge0, edge1, x) => {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};
const finite = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);

/** Smooth 1D value noise in [0, 1]: a hash per integer, eased between them. */
function valueNoise(t) {
  const i = Math.floor(t), f = t - i;
  const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const u = f * f * (3 - 2 * f);
  return hash(i) + (hash(i + 1) - hash(i)) * u;
}

/**
 * How hard the storm is blowing right now, 0 lull … 1 squall: three octaves of
 * noise for the gusting, and a slow layer that now and then swells into a real
 * squall. Deterministic in storm time, so a replayed storm gusts the same way.
 */
export function squallAt(seconds) {
  const gusting = valueNoise(seconds * 0.11) * 0.5 + valueNoise(seconds * 0.37 + 17) * 0.3 + valueNoise(seconds * 1.3 + 41) * 0.2;
  const burst = smoothstep(0.62, 0.92, valueNoise(seconds * 0.045 + 93));
  return clamp01(gusting * 0.75 + burst * 0.6);
}

/**
 * Multiplier a squall puts on precipitation and wind, by how windy the storm is:
 * a still drizzle barely varies; a blizzard runs from 0.7x in a lull to 1.6x.
 */
export function squallFactor(squall, wind) {
  return 1 + smoothstep(0.35, 1, wind) * (squall * 0.9 - 0.3);
}

/**
 * What the UI's weather mode asks of the storm. `kind` forces rain or snow
 * (an explicit mode); `auto` leaves it to the climate. `cloud` and `wind` are
 * floors for the dry modes; only `storm` brings `thunder`. `gain` keeps intensities above 1 (QA captures)
 * denser than a full storm, as they were before the ladder.
 */
export function stormTargetForSettings(settings, enabled = true) {
  const mode = enabled ? settings?.weatherMode : 'off';
  const intensity = Math.max(0, finite(settings?.weatherIntensity, 0));
  const level = Math.min(1, intensity);
  const target = { storm: 0, cloud: 0, wind: 0, sand: 0, kind: 'auto', thunder: false, gain: Math.max(1, intensity) };
  if (mode === 'rain') Object.assign(target, { storm: level, kind: 'rain' });
  else if (mode === 'snow') Object.assign(target, { storm: level, kind: 'snow' });
  else if (mode === 'storm') Object.assign(target, { storm: level, thunder: true });
  else if (mode === 'overcast') target.cloud = level;
  // A sandstorm's puffs are their own system; its air is the sky's (`sandAirLook`), and it is a gale.
  else if (mode === 'sandstorm') Object.assign(target, { cloud: level * 0.4, wind: level, sand: level });
  else if (mode === 'wind') target.wind = level;
  return target;
}

/**
 * `?storm=<0..1>&stormSnap=1&stormKind=rain|snow` for captures and perf runs.
 * @returns {{ storm: number, kind: string, snap: boolean } | null}
 */
export function readStormOverride(search) {
  const params = new URLSearchParams(search ?? '');
  if (!params.has('storm')) return null;
  const kind = params.get('stormKind');
  return {
    storm: clamp01(finite(params.get('storm'), 0)),
    kind: kind === 'rain' || kind === 'snow' ? kind : 'auto',
    snap: params.get('stormSnap') === '1',
  };
}

export class StormState {
  storm = 0;
  cloud = 0;
  wind = 0;
  sand = 0;
  precip = 0;
  snowShare = 0;
  target = stormTargetForSettings(null);
  /** Seconds of storm time: what the squall noise reads. */
  time = 0;
  /** Captures and QA hold the storm still: no squall, factor 1. */
  squallFrozen = false;
  /** The frozen per-frame view every consumer reads. */
  frame = StormState.emptyFrame();

  static emptyFrame() {
    return Object.freeze({ storm: 0, cloud: 0, wind: 0, sand: 0, precip: 0, rain: 0, snow: 0, lightning: 0, snowShare: 0, gain: 1, squall: 0, squallFactor: 1 });
  }

  /** @param {ReturnType<typeof stormTargetForSettings>} target */
  setTarget(target) {
    this.target = { ...target };
  }

  /** Climate's share of snow (0 rain … 1 snow); sleet in between. */
  setSnowShare(share) {
    this.snowShare = clamp01(finite(share, 0));
  }

  /** Jump every channel to its target: captures, QA, and the first frame. */
  snap() {
    this.storm = this.target.storm;
    this.cloud = this.cloudTarget();
    this.wind = this.windTarget();
    this.sand = this.target.sand ?? 0;
    this.precip = this.precipTarget();
    this.publish();
    return this.frame;
  }

  step(deltaSeconds) {
    const dt = Math.max(0, Math.min(1, finite(deltaSeconds, 0)));
    if (dt > 0 && !this.squallFrozen) this.time += dt;
    if (dt > 0) {
      const rate = (this.target.storm - this.storm) / APPROACH_TAU;
      this.storm = clamp01(this.storm + Math.max(-FALL_RATE, Math.min(RISE_RATE, rate)) * dt);
      if (Math.abs(this.target.storm - this.storm) < 1e-4) this.storm = this.target.storm;
      this.cloud = lag(this.cloud, this.cloudTarget(), CLOUD_TAU, dt);
      this.wind = lag(this.wind, this.windTarget(), WIND_TAU, dt);
      this.sand = lag(this.sand, this.target.sand ?? 0, WIND_TAU, dt);
      this.precip = lag(this.precip, this.precipTarget(), PRECIP_TAU, dt);
    }
    this.publish();
    return this.frame;
  }

  cloudTarget() {
    // The sky leads the storm by 0.1, ramped in so a clear sky stays clear.
    const led = Math.min(1, this.storm + 0.1 * smoothstep(0, 0.1, this.storm));
    return Math.max(this.target.cloud, led);
  }

  windTarget() {
    return Math.max(this.target.wind, this.storm);
  }

  precipTarget() {
    // Nothing falls until the cloud is in.
    return smoothstep(PRECIP_START, 1, this.storm);
  }

  publish() {
    const share = this.target.kind === 'snow' ? 1 : this.target.kind === 'rain' ? 0 : this.snowShare;
    const precip = this.precip < CHANNEL_EPSILON ? 0 : this.precip;
    const { gain } = this.target;
    const wind = this.wind < CHANNEL_EPSILON ? 0 : this.wind;
    // A windy storm comes in squalls: denser fall, harder wind, then a lull.
    const gusting = this.squallFrozen ? 0 : squallAt(this.time) * smoothstep(0.35, 1, wind);
    const factor = this.squallFrozen ? 1 : squallFactor(squallAt(this.time), wind);
    this.frame = Object.freeze({
      storm: this.storm,
      cloud: this.cloud < CHANNEL_EPSILON ? 0 : this.cloud,
      wind: Math.min(1.3, wind * factor),
      /** The dust in the air, eased like the wind that lifts it. */
      sand: this.sand < CHANNEL_EPSILON ? 0 : this.sand,
      precip,
      rain: precip * (1 - share) * gain * factor,
      snow: precip * share * gain * factor,
      // Real thunderstorms only. Earlier than the plan's 0.78 so the UI's
      // default storm (intensity 0.7) keeps its lightning.
      lightning: this.target.thunder ? smoothstep(0.6, 0.9, this.storm) * (1 - share) : 0,
      snowShare: share,
      gain,
      /** 0 lull … 1 squall, weighted by how windy the storm is: the sky and sound follow it. */
      squall: gusting,
      squallFactor: factor,
    });
  }
}

function lag(value, target, tau, dt) {
  const next = target + (value - target) * Math.exp(-dt / tau);
  return Math.abs(next - target) < 1e-4 ? target : next;
}
