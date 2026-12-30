const JSON_HEADERS = { 'content-type': 'application/json' };

/**
 * The World Simulator as a service of its own (`world-simulator/`), reached through Vite's proxy.
 * @implements {import('./WorldSimulatorClient.js').SimulatorBackend}
 */
export class HttpSimulatorBackend {
  /** @param {{ config: object, request?: typeof fetch }} options `config` is `simulator` of config/sleep.yaml */
  constructor({ config, request = (...args) => globalThis.fetch(...args) }) {
    Object.assign(this, { config, request });
  }

  /** @returns {Promise<{ status: number, data: ?object }>} */
  async #ask(path, body, signal) {
    const response = await this.request(`${this.config.path}/scenarios${path}`, body ? { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body), signal } : { signal });
    const json = await response.json().catch(() => null);
    return { status: response.status, data: response.ok ? json?.data ?? null : null };
  }

  async people(signal) {
    const { data } = await this.#ask(`/${this.config.scenario.id}/export/game`, null, signal);
    return data?.index && data.files ? data : null;
  }

  async prepare(signal) {
    const { id, name, seed, scope } = this.config.scenario;
    if ((await this.#ask(`/${id}`, null, signal)).status !== 404) return 'found';
    const made = await this.#ask('', { name, seed, scope }, signal);
    if (made.data?.id !== id) throw new Error(`The game's scenario was made as "${made.data?.id}", not "${id}".`);
    return 'created';
  }

  /** A service from before the camps, or the meetings, does not know the question and is told another night. */
  async tell({ slain, evidence, met }, signal) {
    const { id } = this.config.scenario, heard = async (path, body) => (await this.#ask(`/${id}/${path}`, body, signal)).status < 300;
    return { slain: await heard('outlaws', { slain, evidence }), met: met.length > 0 && await heard('meetings', { people: met }) };
  }

  async live(days, signal) {
    const { id } = this.config.scenario, step = await this.#ask(`/${id}/step`, { days }, signal);
    if (!step.data) throw new Error(`It answered ${step.status}.`);
    const { date } = step.data, [people, events] = await Promise.all([this.people(signal), this.#ask(`/${id}/events?limit=200`, null, signal)]);
    // What happened to somebody, not what was done to the scenario.
    return { date, people, events: (events.data ?? []).filter(({ day, data }) => day > date.day - days && data?.eventId) };
  }

  /** The service keeps every night by itself. */
  async keep() {}
}
