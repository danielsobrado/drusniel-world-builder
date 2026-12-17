import { resolveSkyLook } from './SkyLook.js';

/** The preset of the clock's midday (TIME_PRESET_ANCHORS): the light other scenes are tuned against. */
export const NOON_PRESET = 'highfield';
/** Hours taken for day and night while the sky is held on a look that stands for no hour. */
const HELD_DAY = 12, HELD_NIGHT = 0;

/**
 * Moves the sky on with the clock, and tells places that are drawn apart from the world what the sky over them is.
 * The look stays `SkyLookController`'s; this only reads it.
 */
export class SkyClock {
  /**
   * @param {object} options
   * @param {?import('./dayNightCycle.js').DayNightCycle} options.cycle
   * @param {?import('./SkyLookController.js').SkyLookController} options.looks
   * @param {?{ config: object, setCelestial: Function }} options.skyView
   */
  constructor({ cycle, looks, skyView }) {
    Object.assign(this, { cycle, looks, skyView });
    this.noon = skyView ? resolveSkyLook(skyView.config.sky, NOON_PRESET) : null;
  }

  /** @param {number} seconds of real time since the last call */
  advance(seconds) {
    if (this.cycle) {
      // The clock blends the two presets the hour lies between, so the sun moves on continuously; `setTimeBlend`
      // ignores a repeat. Paused, the sky keeps whatever look was chosen by hand.
      this.cycle.update(seconds);
      if (!this.cycle.paused) this.looks?.setTimeBlend(this.cycle.weights);
      this.skyView?.setCelestial(this.cycle.evaluate());
    }
    this.looks?.update(seconds);
  }

  get hour() {
    if (this.cycle && !this.cycle.paused) return this.cycle.hour;
    return this.looks?.night ? HELD_NIGHT : HELD_DAY;
  }

  /** @returns {?{ hour: number, look: object, noon: object }} null where the world has no sky */
  read() {
    return this.looks ? { hour: this.hour, look: this.looks.current, noon: this.noon } : null;
  }
}
