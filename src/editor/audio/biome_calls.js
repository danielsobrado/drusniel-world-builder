import { AmbientOneShots } from './ambient_one_shots.js';
import { SampleBank } from './sample_bank.js';
import { ShuffleBag } from './audio_variations.js';

/** Generated calls (ElevenLabs SFX v3, see public/audio/biome-calls/README.md). */
export const BIOME_CALL_ROOT = 'audio/biome-calls/';
export const BIOME_CALL_PERIODS = Object.freeze(['day', 'night']);
/** Variations generated per call: `<call>-01.mp3` … */
const TAKES = 3;

/**
 * Every call a biome row may list under `calls.day` / `calls.night` in
 * config/biome-looks.yaml: seconds between calls at full weight and its level.
 */
export const BIOME_CALLS = Object.freeze({
  'desert-lark': { interval: [9, 22], volume: 0.2 },
  jackal: { interval: [25, 60], volume: 0.22 },
  'hawk-cry': { interval: [20, 50], volume: 0.18 },
  'wolf-howl': { interval: [30, 75], volume: 0.24 },
  hornbill: { interval: [12, 30], volume: 0.2 },
  hyena: { interval: [25, 60], volume: 0.22 },
  skylark: { interval: [10, 24], volume: 0.18 },
  nightjar: { interval: [14, 34], volume: 0.18 },
  parakeets: { interval: [15, 35], volume: 0.2 },
  gecko: { interval: [12, 30], volume: 0.18 },
  woodpecker: { interval: [16, 40], volume: 0.2 },
  songthrush: { interval: [8, 20], volume: 0.2 },
  'tawny-owl': { interval: [16, 40], volume: 0.22 },
  'howler-monkey': { interval: [30, 70], volume: 0.22 },
  toucan: { interval: [12, 30], volume: 0.2 },
  potoo: { interval: [20, 45], volume: 0.2 },
  wren: { interval: [10, 26], volume: 0.18 },
  raven: { interval: [18, 45], volume: 0.2 },
  'screech-owl': { interval: [16, 40], volume: 0.2 },
  ptarmigan: { interval: [16, 40], volume: 0.18 },
  'ice-crack': { interval: [20, 50], volume: 0.26 },
  'reed-warbler': { interval: [8, 20], volume: 0.18 },
  heron: { interval: [25, 60], volume: 0.2 },
  bittern: { interval: [20, 50], volume: 0.22 },
  rockfall: { interval: [25, 60], volume: 0.2 },
  sandgrouse: { interval: [14, 34], volume: 0.18 },
  wheatear: { interval: [12, 30], volume: 0.17 },
  'eagle-owl': { interval: [18, 45], volume: 0.22 },
  'desert-cricket': { interval: [7, 18], volume: 0.12 },
  'horned-lark': { interval: [10, 26], volume: 0.17 },
  marmot: { interval: [18, 45], volume: 0.18 },
  'fox-bark': { interval: [30, 75], volume: 0.2 },
  guineafowl: { interval: [20, 50], volume: 0.18 },
  'ring-dove': { interval: [12, 30], volume: 0.18 },
  cuckoo: { interval: [16, 40], volume: 0.2 },
  corncrake: { interval: [14, 34], volume: 0.16 },
  'grouse-drum': { interval: [28, 65], volume: 0.22 },
  peafowl: { interval: [28, 65], volume: 0.2 },
  barbet: { interval: [12, 30], volume: 0.17 },
  'scops-owl': { interval: [12, 30], volume: 0.18 },
  'tree-frogs': { interval: [9, 22], volume: 0.17 },
  blackbird: { interval: [9, 22], volume: 0.2 },
  nightingale: { interval: [10, 26], volume: 0.19 },
  'stag-roar': { interval: [40, 90], volume: 0.22 },
  macaw: { interval: [18, 45], volume: 0.2 },
  oropendola: { interval: [16, 38], volume: 0.2 },
  'varied-thrush': { interval: [14, 34], volume: 0.18 },
  crossbill: { interval: [12, 30], volume: 0.17 },
  'great-grey-owl': { interval: [20, 50], volume: 0.22 },
  'snow-bunting': { interval: [12, 30], volume: 0.17 },
  'wild-geese': { interval: [35, 80], volume: 0.2 },
  'snowy-owl': { interval: [22, 55], volume: 0.2 },
  'ice-groan': { interval: [28, 65], volume: 0.26 },
  'snow-slide': { interval: [35, 80], volume: 0.22 },
  crane: { interval: [25, 60], volume: 0.2 },
  bullfrog: { interval: [12, 30], volume: 0.2 },
  'wild-ducks': { interval: [20, 50], volume: 0.18 },
  'canyon-wren': { interval: [14, 34], volume: 0.18 },
});

const NO_CALLS = Object.freeze([]);
/** How many of a row's animals are about at once, and for how many seconds until one leaves for another. */
const CAST_SIZE = 2;
const CAST_SECONDS = Object.freeze([70, 170]);

const clamp01 = (value) => (value < 0 ? 0 : value > 1 ? 1 : value);

/**
 * How much of each call the listener hears, 0..1: the share of the ground
 * round them whose biome row lists it for this time of day, quietened by the
 * weather.
 *
 * @param {object} surroundings
 * @param {number[]} surroundings.tiles tile ids sampled around the listener
 * @param {{ day: Record<number, readonly string[]>, night: Record<number, readonly string[]> }} surroundings.callsByTile
 * @param {boolean} surroundings.night
 * @param {number} surroundings.hush 0..1, rain, blizzard or gale
 * @param {boolean} [surroundings.underwater]
 * @param {(row: readonly string[]) => readonly string[]} [surroundings.pick] which of a row's calls are about now (CallCast)
 */
export function biomeCallWeights({ tiles, callsByTile, night, hush, underwater = false, pick = (row) => row }) {
  const weights = {};
  if (underwater || !tiles.length || !callsByTile) return weights;
  const rows = callsByTile[night ? 'night' : 'day'];
  for (const tile of tiles) {
    for (const call of pick(rows[tile] ?? NO_CALLS)) weights[call] = (weights[call] ?? 0) + 1;
  }
  const quiet = 1 - clamp01(hush) * 0.8;
  for (const call of Object.keys(weights)) weights[call] = clamp01((weights[call] / tiles.length) * 1.4) * quiet;
  return weights;
}

/**
 * Which of a biome's animals are about: two at a time, one of them giving way
 * to another every minute or two, so the same wood never sounds the same way
 * for long.
 */
export class CallCast {
  constructor({ random = Math.random } = {}) {
    this.random = random;
    this.seconds = 0;
    this.casts = new Map();
    this.pick = this.pick.bind(this);
  }

  advance(dt) {
    this.seconds += dt;
  }

  nextChange() {
    return this.seconds + CAST_SECONDS[0] + this.random() * (CAST_SECONDS[1] - CAST_SECONDS[0]);
  }

  /** @param {readonly string[]} row a biome's calls for the period; the same array each time */
  pick(row) {
    if (row.length <= CAST_SIZE) return row;
    let cast = this.casts.get(row);
    if (!cast) {
      const bag = new ShuffleBag(row, this.random);
      cast = { bag, about: Array.from({ length: CAST_SIZE }, () => bag.next()), until: this.nextChange() };
      this.casts.set(row, cast);
    } else if (this.seconds >= cast.until) {
      let next = cast.bag.next();
      while (cast.about.includes(next)) next = cast.bag.next();
      cast.about = [...cast.about.slice(1), next];
      cast.until = this.nextChange();
    }
    return cast.about;
  }
}

/** Plays the calls round the listener, each fetched the first time it is heard. */
export class BiomeCalls {
  /**
   * @param {object} options
   * @param {() => AudioContext | null} options.getContext
   * @param {() => AudioNode | null} options.getDestination
   * @param {string} [options.baseUrl]
   */
  constructor({ getContext, getDestination, baseUrl = '/', random = Math.random }) {
    this.bank = new SampleBank({ getContext, getDestination, baseUrl, root: BIOME_CALL_ROOT });
    const definitions = Object.fromEntries(Object.entries(BIOME_CALLS).map(([call, kind]) => [call, {
      ...kind,
      samples: Array.from({ length: TAKES }, (_, index) => `${call}-${String(index + 1).padStart(2, '0')}.mp3`),
    }]));
    this.calls = new AmbientOneShots({ bank: this.bank, definitions, random });
  }

  update(weights, dt, listener, destination, enabled) {
    this.calls.update(weights, dt, listener, destination, [], enabled);
  }

  dispose() {
    this.calls.dispose();
  }
}

export const BIOME_CALL_TAKES = TAKES;
