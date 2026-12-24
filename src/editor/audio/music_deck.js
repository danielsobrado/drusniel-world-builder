/** Tracks of the score (public/audio/music), streamed: a decoded one would be some thirty megabytes. */
export class MusicDeck {
  /**
   * @param {object} options
   * @param {() => AudioContext | null} options.getContext
   * @param {() => AudioNode | null} options.getDestination
   * @param {string} [options.baseUrl]
   * @param {(url: string) => HTMLAudioElement} [options.createElement]
   */
  constructor({ getContext, getDestination, baseUrl = '/', createElement = (url) => new Audio(url) }) {
    Object.assign(this, { getContext, getDestination, baseUrl, createElement });
  }

  /**
   * Start a track, silent. Null while there is no audio yet: browsers allow it after the first click or key.
   * @returns {?{ gain: AudioParam, left: () => number, close: () => void }} `left`: seconds to its end, Infinity until known, 0 once over or broken
   */
  open(name) {
    const context = this.getContext(), destination = this.getDestination();
    if (!context || !destination || context.state === 'suspended') return null;
    const element = this.createElement(`${this.baseUrl}audio/music/${name}.mp3`);
    const source = context.createMediaElementSource(element), gain = context.createGain();
    gain.gain.value = 0;
    source.connect(gain);
    gain.connect(destination);
    let broken = false;
    element.play()?.catch?.(() => { broken = true; });
    return {
      gain: gain.gain,
      left: () => {
        if (broken || element.ended || element.error) return 0;
        return Number.isFinite(element.duration) ? element.duration - element.currentTime : Infinity;
      },
      close: () => {
        element.pause();
        element.removeAttribute?.('src');
        element.load?.();
        source.disconnect();
        gain.disconnect();
      },
    };
  }
}
