import { connectSimulator } from '../../labs/simulator.js';
import { SimulatorSaves } from './SimulatorSaves.js';

/**
 * The World Simulator in this page, on a thread of its own that lives for a night. By day only what it kept is left.
 * @implements {import('./WorldSimulatorClient.js').SimulatorBackend}
 */
export class LocalSimulatorBackend {
  #night = null;

  /**
   * @param {object} options
   * @param {object} options.config `simulator` of config/sleep.yaml
   * @param {string} options.maps address of the map library's manifest
   */
  constructor({ config, maps, saves = new SimulatorSaves(), connect = connectSimulator }) {
    Object.assign(this, { config, maps, saves, connect });
  }

  people() {
    return this.saves.people(this.config.scenario.id);
  }

  /** The answer of the thread. One that fails, or is waited for in vain, ends the night with nothing kept. */
  async #ask(method, argument, signal) {
    const night = this.#night ??= this.connect();
    let stop;
    const given = new Promise((_, reject) => { stop = () => reject(signal.reason); });
    signal?.addEventListener('abort', stop, { once: true });
    try {
      return await Promise.race([night.ask(method, argument), given]);
    } catch (error) {
      this.#end();
      throw error;
    } finally {
      signal?.removeEventListener('abort', stop);
    }
  }

  #end() {
    this.#night?.dispose();
    this.#night = null;
  }

  prepare(signal) {
    const { scenario, map, changes } = this.config;
    return this.#ask('open', { scenario, map, changes, maps: this.maps }, signal);
  }

  tell(told, signal) {
    return this.#ask('tell', told, signal);
  }

  /** Some days at a time, so that when time is up one wakes to those that did pass. */
  async live(days, signal) {
    const events = [];
    let date = null;
    for (let left = days; left > 0 && !(date && signal?.aborted);) {
      const slice = Math.min(left, this.config.sliceDays), passed = await this.#ask('step', slice, date ? undefined : signal);
      date = passed.date;
      events.push(...passed.events);
      left -= slice;
    }
    return { date, people: await this.#ask('people'), events: events.sort((a, b) => b.importance - a.importance || b.day - a.day) };
  }

  async keep() {
    await this.#ask('keep');
    this.#end();
  }
}
