const JSON_HEADERS = { 'content-type': 'application/json' };
/** Kind of the simulator's event when a nameless inhabitant gets a name. */
const COME_INTO_FOCUS = 'promoted';

/**
 * The World Simulator (`world-simulator/`) as the game runs it: one scenario of its own, moved on while the player sleeps.
 * Without a simulator every answer is null, and the game keeps the people it has.
 */
export class WorldSimulatorClient {
  /**
   * @param {object} options
   * @param {object} options.config `simulator` of config/sleep.yaml
   * @param {?import('../combat/SlainPeople.js').SlainPeople} [options.slain]
   * @param {?import('../actors/ResidentMemory.js').ResidentMemory} [options.met]
   * @param {typeof fetch} [options.request]
   */
  constructor({ config, slain = null, met = null, request = (...args) => globalThis.fetch(...args) }) {
    Object.assign(this, { config, slain, met, request });
  }

  /** @returns {Promise<{ status: number, data: ?object }>} */
  async #ask(path, body, signal) {
    const response = await this.request(`${this.config.path}/scenarios${path}`, body ? { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body), signal } : { signal });
    const json = await response.json().catch(() => null);
    return { status: response.status, data: response.ok ? json?.data ?? null : null };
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

  async #people(signal) {
    const { data } = await this.#ask(`/${this.config.scenario.id}/export/game`, null, signal);
    return data?.index && data.files ? data : null;
  }

  /** Its people as they are now, `{ index, files }`, or null: also where nobody has slept yet. */
  current() {
    return this.#reach((signal) => this.#people(signal));
  }

  /** Makes the game's scenario where there is none yet, has its outlaws make their camps, and tells whom the player has slain and met. */
  async #prepare(signal) {
    const { id, name, seed, scope } = this.config.scenario, tell = async () => {
      const slain = this.slain?.untold ?? [], { status } = await this.#ask(`/${id}/outlaws`, { slain, evidence: this.slain?.evidence(slain) ?? [] }, signal);
      if (status >= 300) return status;
      this.slain?.tell(slain);
      const met = this.met?.untold ?? [];
      if (met.length && (await this.#ask(`/${id}/meetings`, { people: met }, signal)).status < 300) this.met.tell(met);
      return status;
    };
    // A simulator from before the camps does not know the question, but may well have the scenario.
    if (await tell() !== 404 || (await this.#ask(`/${id}`, null, signal)).status !== 404) return;
    const made = await this.#ask('', { name, seed, scope }, signal);
    if (made.data?.id !== id) throw new Error(`The game's scenario was made as "${made.data?.id}", not "${id}".`);
    for (const known of [this.slain, this.met]) known?.tell(known.all, false);
    await tell();
  }

  /**
   * Lets days go by.
   * @param {number} days
   * @returns {Promise<?{ date: object, people: object, news: string[] }>}
   */
  advance(days) {
    const { scenario: { id }, mostDays, news } = this.config, body = { days: Math.min(mostDays, Math.max(1, Math.floor(days))) };
    return this.#reach(async (signal) => {
      await this.#prepare(signal);
      const step = await this.#ask(`/${id}/step`, body, signal);
      if (!step.data) throw new Error(`It answered ${step.status}.`);
      const { date } = step.data, [people, events] = await Promise.all([this.#people(signal), this.#ask(`/${id}/events?limit=200`, null, signal)]);
      if (!people) throw new Error('It gave no people.');
      // What happened to somebody, not what was done to the scenario, nor that a name was found for somebody.
      const told = (events.data ?? []).filter(({ day, kind, data }) => day > date.day - body.days && data?.eventId && kind !== COME_INTO_FOCUS).slice(0, news).map(({ message }) => message);
      return { date, people, news: told };
    });
  }
}
