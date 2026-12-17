import * as THREE from 'three/webgpu';
import { NOON_PRESET } from '../stylized/sky/SkyClock.js';
import { SKY_PRESETS } from '../stylized/sky/SkyPresets.js';
import { skyAmbientColor } from '../stylized/sky/skyAmbient.js';
import { skyDirection } from './gen/DayBake.js';
import { locationLight } from './materials/LocationShading.js';

/** A colour of noon this dark says nothing about how it changes. */
const DARKEST = 0.02;
/** What sunlight picks up from the rock it comes back off. */
const ROCK_TINT = new THREE.Color(1.08, 1, 0.9);

/** What a world without a sky is taken to show. */
const ALWAYS_NOON = Object.freeze({ look: SKY_PRESETS[NOON_PRESET], noon: SKY_PRESETS[NOON_PRESET] });

const colour = (hex, strength = 1) => new THREE.Color(hex).multiplyScalar(strength);

/** How much of noon's colour is left at another hour, channel by channel and never more than `most`. */
function beside(now, noon, most) {
  const share = (channel) => Math.min(most, now[channel] / Math.max(DARKEST, noon[channel]));
  return new THREE.Color(share('r'), share('g'), share('b'));
}

/**
 * The light of the hour over a place that keeps its own scene.
 *
 * Its lighting profile says what its noon is like. Every other hour is that noon, changed as the world's sky has changed
 * since its own: so a smoky hold stays smoky, and its dusk is still the dusk outside, under the same sun.
 */
export class LocationDaylight {
  #suns;
  #direction = new THREE.Vector3();

  /**
   * @param {object} options
   * @param {object} options.lighting a profile with `sky` and `daylight`
   * @param {number[]} options.bounceShares from `DayBake`
   * @param {THREE.Scene} options.scene
   * @param {{ tones: object }} options.sky from `createSky`
   */
  constructor({ lighting, bounceShares, scene, sky }) {
    Object.assign(this, { lighting, bounceShares, scene, tones: sky.tones });
    this.#suns = lighting.daylight.suns.map(([elevation, azimuth]) => new THREE.Vector3(...skyDirection(elevation, azimuth)));
    this.weights = new Array(this.#suns.length).fill(0);
    this.look = null;
  }

  /** Counts each baked sun by how near the real one is to it. */
  #weigh(direction) {
    const { spread } = this.lighting.daylight, away = this.#suns.map((sun) => (sun.angleTo(direction) / THREE.MathUtils.degToRad(spread)) ** 2);
    const nearest = Math.min(...away), shares = away.map((distance) => Math.exp(nearest - distance)), total = shares.reduce((sum, share) => sum + share, 0);
    shares.forEach((share, index) => { this.weights[index] = share / total; });
  }

  /** @param {?{ look: object, noon: object }} outside the looks of this hour and of noon (SkyClock) */
  apply(outside) {
    const { look, noon } = outside ?? ALWAYS_NOON;
    if (look === this.look) return;
    this.look = look;
    const { sky, bakeGain = 1, background, fog, ambientUp, ambientDown, daylight: { brightest } } = this.lighting, { day } = locationLight, { tones } = this;
    const change = (key) => beside(colour(look[key]), colour(noon[key]), brightest);
    const sun = beside(colour(look.directionalColor, look.directionalIntensity), colour(noon.directionalColor, noon.directionalIntensity), brightest);
    const open = beside(skyAmbientColor(look).multiplyScalar(look.ambientIntensity), skyAmbientColor(noon).multiplyScalar(noon.ambientIntensity), brightest);
    const air = change('fogColor');

    this.#direction.set(...skyDirection(look.sunElevation, look.sunAzimuth));
    this.#weigh(this.#direction);
    day.sunDirection.value.copy(this.#direction);
    day.sunsA.value.fromArray(this.weights, 0);
    day.sunsB.value.fromArray(this.weights, 4);
    day.sun.value.copy(colour(sky.sun.color, sky.sun.intensity * bakeGain)).multiply(sun);
    day.sky.value.copy(colour(sky.skylight.color, sky.skylight.intensity * bakeGain)).multiply(open);
    day.bounce.value.copy(day.sun.value).multiply(ROCK_TINT)
      .multiplyScalar(this.weights.reduce((sum, weight, index) => sum + weight * this.bounceShares[index], 0));
    day.beam.value.copy(open);
    locationLight.ambientUp.value.set(ambientUp).multiply(open);
    locationLight.ambientDown.value.set(ambientDown).multiply(open);

    this.scene.background.set(background).multiply(air);
    this.scene.fog.color.set(fog.color).multiply(air);
    tones.sunDirection.value.copy(this.#direction);
    tones.sun.value.set(sky.sun.color).multiply(sun);
    tones.zenith.value.set(sky.zenith).multiply(change('highColor'));
    tones.horizon.value.set(sky.horizon).multiply(change('lowColor'));
    tones.ground.value.set(sky.ground).multiply(air);
    tones.cloud.value.set(sky.cloudColor).multiply(change('cloudEdge'));
    tones.stars.value = sky.stars * (look.nightness ?? 0);
    tones.peaks.value.copy(sun).add(open).multiplyScalar(0.5);
  }
}
