import { createTalkEngine } from './createTalkEngine.js';
import { talkMessages } from './talkPrompt.js';
import { graphicsObstacle, spaceObstacle } from './talkSupport.js';
import { tidyReply } from './tidyReply.js';

export const TALK = Object.freeze({
  checking: 'checking', consent: 'consent', loading: 'loading', ready: 'ready', answering: 'answering',
  unavailable: 'unavailable', failed: 'failed', closed: 'closed',
});

/**
 * One conversation with one person. The model is loaded for it and freed with it. What is said stays in `lines` until then:
 * it is kept nowhere and told to nobody.
 */
export class TalkSession {
  #engine = null;
  #stall = null;

  /**
   * @param {object} options
   * @param {object} options.person `simulatedPerson`
   * @param {object} options.config config/talk.yaml
   * @param {import('./TalkStore.js').TalkStore} options.store
   * @param {(session: TalkSession) => void} options.onChange
   * @param {() => object} [options.createEngine]
   * @param {{ graphics: (model: object) => Promise<?string>, space: (model: object) => Promise<?string> }} [options.support]
   */
  constructor({ person, config, store, onChange, createEngine = createTalkEngine, support = { graphics: graphicsObstacle, space: spaceObstacle } }) {
    Object.assign(this, { person, config, store, onChange, createEngine, support });
    this.state = TALK.checking;
    /** Why talk cannot be had, one of `OBSTACLE`. */
    this.obstacle = null;
    this.progress = 0;
    /** Whether the model has been ready in this conversation. */
    this.loaded = false;
    /** @type {{ role: 'user' | 'assistant', content: string }[]} */
    this.lines = [];
    /** The answer being given. */
    this.speaking = '';
  }

  get #closed() {
    return this.state === TALK.closed;
  }

  #turn(state, more = {}) {
    if (this.#closed) return;
    Object.assign(this, more, { state });
    this.onChange(this);
  }

  /** Loads a model that is already here, or stops at `consent`. */
  async start() {
    const { model } = this.config, graphics = await this.support.graphics(model);
    if (graphics) { this.#turn(TALK.unavailable, { obstacle: graphics }); return; }
    if (await this.store.isDownloaded()) { await this.#load(); return; }
    const space = await this.support.space(model);
    this.#turn(space ? TALK.unavailable : TALK.consent, { obstacle: space });
  }

  /** The player agrees to the download. */
  async agree() {
    if (this.state === TALK.consent) await this.#load();
  }

  async #load() {
    this.#turn(TALK.loading);
    if (this.#closed) return;
    try {
      this.#engine = this.createEngine();
      await this.#engine.load(this.config.model, (progress) => this.#turn(TALK.loading, { progress }));
      if (this.#closed) return;
      this.store.markDownloaded();
      this.#turn(TALK.ready, { loaded: true });
    } catch (error) {
      this.#fail(error);
    }
  }

  /** @param {string} text what the player says */
  async say(text) {
    const said = text.trim().slice(0, this.config.conversation.longest);
    if (this.state !== TALK.ready || !said) return;
    const { reply: { maxTokens, temperature } } = this.config;
    const messages = talkMessages({ person: this.person, history: this.lines, said, config: this.config });
    this.#turn(TALK.answering, { lines: [...this.lines, { role: 'user', content: said }], speaking: '' });
    this.#watch();
    try {
      const { text: answer, cutOff } = await this.#engine.reply({ messages, maxTokens, temperature }, (part) => {
        this.#watch();
        this.#turn(TALK.answering, { speaking: tidyReply(part) });
      });
      this.#rest();
      const content = tidyReply(answer, { cutOff });
      if (!content) throw new Error('The language model gave an empty answer.');
      this.#turn(TALK.ready, { lines: [...this.lines, { role: 'assistant', content }], speaking: '' });
    } catch (error) {
      this.#fail(error);
    }
  }

  /** A model whose graphics device is gone may never answer. */
  #watch() {
    this.#rest();
    if (this.#closed) return;
    this.#stall = setTimeout(() => this.#fail(new Error('The language model stopped answering.')), this.config.reply.stallSeconds * 1000);
  }

  #rest() {
    clearTimeout(this.#stall);
  }

  #free() {
    this.#rest();
    this.#engine?.dispose();
    this.#engine = null;
  }

  #fail(error) {
    if (this.#closed || this.state === TALK.failed) return;
    console.warn('Talk stopped.', error);
    this.#turn(TALK.failed, { speaking: '' });
    this.#free();
  }

  /** Ends the conversation, a download or an answer under way included, and frees the model. */
  close() {
    this.state = TALK.closed;
    this.#free();
  }
}
