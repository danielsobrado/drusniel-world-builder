import { MusicDeck } from './music_deck.js';
import { MusicDirector } from './music_director.js';
import { musicMood } from './music_mood.js';

/** Seconds between two looks at where the player is. */
const LOOK_SECONDS = 0.5;

/** Feeds the score from the running world; everything of the world comes in through `readScene`. */
export class WorldMusic {
  /**
   * @param {object} options
   * @param {object} options.config config/music.yaml
   * @param {import('./audio_bus.js').AudioBus} options.audioBus
   * @param {() => object} options.readScene the scene of `musicMood`
   * @param {string} [options.baseUrl]
   */
  constructor({ config, audioBus, readScene, baseUrl = '/' }) {
    Object.assign(this, { config, audioBus, readScene });
    this.director = new MusicDirector({ config, deck: new MusicDeck({
      getContext: () => audioBus.synthManager.ctx, getDestination: () => audioBus.synthManager.master, baseUrl,
    }) });
    this.mood = null;
    this.lastSeconds = null;
    this.nextLook = 0;
  }

  /** @param {number} seconds frame time */
  update(seconds) {
    const dt = this.lastSeconds === null ? 0 : seconds - this.lastSeconds;
    this.lastSeconds = seconds;
    if (seconds >= this.nextLook) {
      this.nextLook = seconds + LOOK_SECONDS;
      this.mood = musicMood(this.config, this.readScene(), this.director.mood);
    }
    this.director.update(dt, this.mood, { enabled: this.audioBus.synthManager.isEnabled(), volume: this.audioBus.musicVolume });
  }

  dispose() {
    this.director.dispose();
  }
}
