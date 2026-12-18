const JSON_HEADERS = { 'content-type': 'application/json' };

/**
 * The World Simulator (`world-simulator/`) as the game runs it: one scenario of its own, moved on while the player sleeps.
 * Without a simulator every answer is null, and the game keeps the people it has.
 */
export class WorldSimulatorClient {
  /** @param {{ config: object, request?: typeof fetch }} options `config`: `simulator` of config/sleep.yaml */
  constructor({ config, request = (...args) => globalThis.fetch(...args) }) {
    Object.assign(this, { config, request });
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

  /**
   * Lets days go by.
   * @param {number} days
   * @returns {Promise<?{ date: object, people: object, news: string[] }>}
   */
  advance(days) {
    const { scenario: { id, name, seed, scope }, mostDays, news } = this.config, body = { days: Math.min(mostDays, Math.max(1, Math.floor(days))) };
    return this.#reach(async (signal) => {
      let step = await this.#ask(`/${id}/step`, body, signal);
      if (step.status === 404) {
        const made = await this.#ask('', { name, seed, scope }, signal);
        if (made.data?.id !== id) throw new Error(`The game's scenario was made as "${made.data?.id}", not "${id}".`);
        step = await this.#ask(`/${id}/step`, body, signal);
      }
      if (!step.data) throw new Error(`It answered ${step.status}.`);
      const { date } = step.data, [people, events] = await Promise.all([this.#people(signal), this.#ask(`/${id}/events?limit=200`, null, signal)]);
      if (!people) throw new Error('It gave no people.');
      // What happened to somebody, not what was done to the scenario.
      const told = (events.data ?? []).filter(({ day, data }) => day > date.day - body.days && data?.eventId).slice(0, news).map(({ message }) => message);
      return { date, people, news: told };
    });
  }
}
