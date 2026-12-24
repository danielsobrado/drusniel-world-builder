import { ShuffleBag } from './audio_variations.js';

/** Seconds for a bed to cover most of the way to its target level. */
export const FADE_SECONDS = 1.6;
/** Seconds a recording is heard before another of the same bed takes over, at random between these. */
export const TURN_SECONDS = Object.freeze([50, 130]);
/** One recording gives way to the next far more slowly than the weather moves a bed. */
const TURN_FADE_SECONDS = 7;
/** A bed with several recordings lets go of a silent one after this long, and comes back with another. */
const SILENT_SECONDS = 20;
const INAUDIBLE = 0.001;

/** Ease a gain toward a target, frame-rate independent. */
export function fadeGain(param, target, dt, seconds = FADE_SECONDS) {
  param.value += (target - param.value) * (1 - Math.exp(-dt * 3 / seconds));
}

function stopVoice(voice) {
  try { voice.source.stop(); } catch { /* already stopped */ }
  voice.gain.disconnect?.();
}

/**
 * Looping beds by name, each faded toward `weight × volume`. A bed's loop is
 * started the first time it is asked to be heard, so beds nobody hears cost
 * nothing. A bed with several recordings starts on any of them and passes from
 * one to another while it plays. Keyed like a Map: `get(name)` is the bed's
 * current `{ source, gain }`.
 */
export class BedSet extends Map {
  /**
   * @param {import('./sample_bank.js').SampleBank} bank
   * @param {Record<string, string | readonly string[]>} paths bank path or paths by bed name
   * @param {Record<string, number>} volumes full-weight gain by bed name
   * @param {number} [fadeSeconds]
   * @param {() => number} [random]
   */
  constructor(bank, paths, volumes, fadeSeconds = FADE_SECONDS, random = Math.random) {
    super();
    this.fadeSeconds = fadeSeconds;
    this.bank = bank;
    this.paths = paths;
    this.volumes = volumes;
    this.random = random;
    this.turns = new Map(Object.entries(paths).map(([name, path]) => {
      const recordings = [path].flat();
      return [name, { bag: new ShuffleBag(recordings, random), several: recordings.length > 1, next: null, left: 0, silent: 0 }];
    }));
    /** Recordings on their way out, as `{ voice }`. */
    this.leaving = new Set();
  }

  /** Start the bed's next recording, or null until it has loaded. */
  startNext(turn, destination) {
    turn.next ??= turn.bag.next();
    const voice = this.bank.loop(turn.next, destination);
    if (!voice) return null;
    voice.path = turn.next;
    turn.next = null;
    turn.left = TURN_SECONDS[0] + this.random() * (TURN_SECONDS[1] - TURN_SECONDS[0]);
    turn.silent = 0;
    return voice;
  }

  update(weights, destination, dt) {
    for (const [name, turn] of this.turns) {
      const target = (weights[name] ?? 0) * this.volumes[name];
      let voice = this.get(name);
      if (!voice) {
        if (target <= INAUDIBLE) continue;
        voice = this.startNext(turn, destination);
        if (!voice) continue;
        this.set(name, voice);
      } else if (turn.several) {
        voice = this.takeTurns(name, turn, voice, target, destination, dt);
        if (!voice) continue;
      }
      // A recording that took over rises as slowly as the one before it falls, until it is there.
      const seconds = voice.rising > 0 ? TURN_FADE_SECONDS : this.fadeSeconds;
      if (voice.rising > 0) voice.rising -= dt;
      fadeGain(voice.gain.gain, target, dt, seconds);
    }
    for (const entry of this.leaving) {
      fadeGain(entry.voice.gain.gain, 0, dt, TURN_FADE_SECONDS);
      if (entry.voice.gain.gain.value > INAUDIBLE) continue;
      this.release(entry.voice);
      this.leaving.delete(entry);
    }
  }

  takeTurns(name, turn, voice, target, destination, dt) {
    if (target <= INAUDIBLE) {
      turn.silent += dt;
      if (turn.silent < SILENT_SECONDS) return voice;
      this.release(voice);
      this.delete(name);
      return null;
    }
    turn.silent = 0;
    turn.left -= dt;
    if (turn.left > 0) return voice;
    const next = this.startNext(turn, destination);
    if (!next) return voice;
    next.rising = TURN_FADE_SECONDS;
    this.leaving.add({ voice });
    this.set(name, next);
    return next;
  }

  /** Decoded loops are megabytes each: keep only those that sound. */
  release(voice) {
    stopVoice(voice);
    this.bank.forget?.(voice.path);
  }

  dispose() {
    for (const voice of this.values()) stopVoice(voice);
    for (const { voice } of this.leaving) stopVoice(voice);
    this.leaving.clear();
    this.clear();
  }
}
