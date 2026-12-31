/** Kind of the simulator's event when a nameless inhabitant gets a name. */
const COME_INTO_FOCUS = 'promoted';

/**
 * Where the simulator runs: in this page (LocalSimulatorBackend) or as a service (HttpSimulatorBackend).
 * @typedef {object} SimulatorBackend
 * @property {(signal: AbortSignal) => Promise<?{ index: object, files: object }>} people as they were after the last night, or null where nobody has slept yet
 * @property {(signal: AbortSignal) => Promise<'found' | 'older' | 'created'>} prepare opens the game's scenario for a night;
 *   one that is not simply `found` may not know what it was told
 * @property {(told: { slain: string[], evidence: object[], met: string[] }, signal: AbortSignal) => Promise<{ slain: boolean, met: boolean }>} tell what it took in
 * @property {(days: number, signal: AbortSignal) => Promise<{ date: object, people: ?object, events: { day: number, kind: string, message: string }[] }>} live
 *   the events that matter most first
 * @property {(signal: AbortSignal) => Promise<void>} keep ends the night: what was told and lived through lasts from here on
 */

/**
 * The World Simulator as the game runs it: one scenario of its own, moved on while the player sleeps.
 * Without a simulator every answer is null, and the game keeps the people it has.
 */
export class WorldSimulatorClient {
  #kept = Promise.resolve();

  /**
   * @param {object} options
   * @param {object} options.config `simulator` of config/sleep.yaml
   * @param {SimulatorBackend} options.backend
   * @param {?import('../combat/SlainPeople.js').SlainPeople} [options.slain]
   * @param {?import('../actors/ResidentMemory.js').ResidentMemory} [options.met]
   */
  constructor({ config, backend, slain = null, met = null }) {
    Object.assign(this, { config, backend, slain, met });
  }

  /** The answer of `work`, or null where the simulator is away, refuses or takes too long. */
  async #reach(work) {
    const signal = AbortSignal.timeout(this.config.timeoutMs);
    try {
      return await work(signal);
    } catch (error) {
      console.info('The World Simulator could not be reached; its people stay as they were.', error?.message ?? error);
      return null;
    }
  }

  /** Its people as they are now, `{ index, files }`, or null: also where nobody has slept yet. */
  current() {
    return this.#reach((signal) => this.backend.people(signal));
  }

  /** Keeps the night while the player is already awake, and only then counts whom it was told of as told. */
  async #keep(told, heard) {
    try {
      await this.backend.keep(AbortSignal.timeout(this.config.timeoutMs));
      if (heard.slain) this.slain?.tell(told.slain);
      if (heard.met) this.met?.tell(told.met);
    } catch (error) {
      console.warn('The World Simulator could not keep this night; the next one begins where it began.', error);
    }
  }

  /**
   * Lets days go by.
   * @param {number} days
   * @returns {Promise<?{ date: object, people: object, news: string[] }>}
   */
  async advance(days) {
    const { mostDays, news } = this.config;
    await this.#kept;
    return this.#reach(async (signal) => {
      if (await this.backend.prepare(signal) !== 'found') for (const known of [this.slain, this.met]) known?.tell(known.all, false);
      const slain = this.slain?.untold ?? [], told = { slain, evidence: this.slain?.evidence(slain) ?? [], met: this.met?.untold ?? [] };
      const heard = await this.backend.tell(told, signal);
      const { date, people, events } = await this.backend.live(Math.min(mostDays, Math.max(1, Math.floor(days))), signal);
      if (!people) throw new Error('It gave no people.');
      this.#kept = this.#keep(told, heard);
      return { date, people, news: events.filter(({ kind }) => kind !== COME_INTO_FOCUS).slice(0, news).map(({ message }) => message) };
    });
  }
}
