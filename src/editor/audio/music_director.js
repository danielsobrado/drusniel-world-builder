import { fadeGain } from './ambient_beds.js';
import { ShuffleBag } from './audio_variations.js';

/** Seconds a track takes to go when another mood calls, and when a fight does. */
const LEAVE_SECONDS = 4, YIELD_SECONDS = 1.2;
/** Seconds one track of a looping mood runs into the next. */
const OVERLAP_SECONDS = 2.5;
/** Seconds before trying again after a track that did not play. */
const RETRY_SECONDS = 20;
/** Longest frame that counts in full: a slow machine keeps time, a tab that was away does not jump. */
const LONGEST_FRAME = 2;

const between = ([least, most], random) => least + random() * (most - least);

/**
 * The score of config/music.yaml: one soft track at a time, chosen by the mood of the place, with quiet between them.
 * Another mood of the same family waits for the track to end; a different one fades it out. A fight cuts in at once,
 * lingers a little, and closes with a phrase of its own.
 */
export class MusicDirector {
  /**
   * @param {object} options
   * @param {object} options.config config/music.yaml
   * @param {{ open: (name: string) => ?object }} options.deck
   */
  constructor({ config, deck, random = Math.random }) {
    Object.assign(this, { config, deck, random });
    this.bags = new Map(Object.entries(config.moods).map(([mood, { tracks }]) => [mood, new ShuffleBag(
      Object.entries(tracks).flatMap(([name, count]) => Array.from({ length: count }, (_, index) => `${name}-${String(index + 1).padStart(2, '0')}`)), random)]));
    this.mood = null;
    this.asked = null;
    this.askedFor = 0;
    this.fought = 0;
    this.sinceBattle = 0;
    this.quiet = 0;
    /** The track that plays: `{ name, mood, voice }`; and those on their way out. */
    this.track = null;
    this.leaving = new Set();
  }

  /** Whether the mood asked for has lasted long enough to follow. */
  settled(asked, dt) {
    if (asked !== this.asked) { this.asked = asked; this.askedFor = 0; } else this.askedFor += dt;
    this.sinceBattle = asked === 'battle' ? 0 : this.sinceBattle + dt;
    if (asked === 'battle' || asked === null || this.mood === null) return true;
    return this.mood === 'battle' ? this.sinceBattle >= this.config.battle.linger : this.askedFor >= this.config.settle;
  }

  follow(mood) {
    const from = this.mood, { moods } = this.config;
    this.mood = mood;
    if (mood === null) { this.leave(LEAVE_SECONDS); return; }
    if (from !== null && moods[from].family === moods[mood].family) return;
    const won = from === 'battle' && this.fought >= this.config.battle.won;
    if (mood === 'battle') this.fought = 0;
    this.leave(mood === 'battle' ? YIELD_SECONDS : LEAVE_SECONDS);
    this.quiet = between(moods[mood].before, this.random);
    if (won) this.start('won');
  }

  leave(seconds) {
    if (this.track) this.leaving.add({ ...this.track, seconds });
    this.track = null;
  }

  start(mood) {
    const name = this.bags.get(mood).next(), voice = this.deck.open(name);
    if (voice) this.track = { name, mood, voice };
    else this.quiet = 1;
  }

  /**
   * @param {number} dt seconds
   * @param {?string} asked the mood of the place (musicMood)
   * @param {{ enabled?: boolean, volume?: number }} [options] the player's settings
   */
  update(dt, asked, { enabled = true, volume = 1 } = {}) {
    if (!(dt > 0)) return;
    const step = Math.min(dt, LONGEST_FRAME), wanted = enabled && volume > 0 ? asked : null;
    if (this.settled(wanted, step) && wanted !== this.mood) this.follow(wanted);
    if (this.mood === 'battle' && wanted === 'battle') this.fought += step;
    this.play(step, volume);
    for (const track of this.leaving) {
      fadeGain(track.voice.gain, 0, step, track.seconds);
      if (track.voice.gain.value > 0.002 && track.voice.left() > 0) continue;
      track.voice.close();
      this.leaving.delete(track);
    }
  }

  play(step, volume) {
    if (this.mood === null) return;
    if (!this.track) {
      this.quiet -= step;
      if (this.quiet <= 0) this.start(this.mood);
      if (!this.track) return;
    }
    const { moods } = this.config, { voice, mood } = this.track, left = voice.left();
    fadeGain(voice.gain, moods[mood].volume * volume, step, moods[mood].fade);
    if (moods[mood].loops && this.mood === mood) {
      if (left > OVERLAP_SECONDS) return;
      if (left > 0) { this.leave(OVERLAP_SECONDS); this.start(mood); } else this.end();
    } else if (left <= 0) this.end();
  }

  /** The track is over, or never began. */
  end() {
    const { voice, mood } = this.track, { rest } = this.config.moods[mood];
    const heard = voice.gain.value > 0.02;
    voice.close();
    this.track = null;
    this.quiet = heard ? between(rest ?? this.config.moods[this.mood].before, this.random) : RETRY_SECONDS;
  }

  dispose() {
    this.leave(0);
    for (const { voice } of this.leaving) voice.close();
    this.leaving.clear();
    this.mood = null;
  }
}
