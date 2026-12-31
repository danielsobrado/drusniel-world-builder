import { connectSimulator } from '../../labs/simulator.js';
import { SimulatorSaves } from './SimulatorSaves.js';

/** What `work` comes to, or the reason of `signal` where that is sooner. */
async function within(work, signal) {
  let stop;
  const over = new Promise((_, reject) => { stop = () => reject(signal.reason); });
  signal.addEventListener('abort', stop, { once: true });
  if (signal.aborted) stop();
  try {
    return await Promise.race([work, over]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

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

  people(signal) {
    return within(this.saves.people(this.config.scenario.id), signal);
  }

  /** The answer of the thread. One that fails, or is waited for in vain, ends the night with nothing kept. */
  async #ask(method, argument, signal) {
    const night = this.#night ??= this.connect();
    try {
      return await within(night.ask(method, argument), signal);
    } catch (error) {
      this.#end();
      throw error;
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

  /** Some days at a time, so that when time is up one wakes to those that did pass. What is still asked then has as long again. */
  async live(days, signal) {
    const events = [], overtime = () => AbortSignal.timeout(this.config.timeoutMs);
    let date = null;
    for (let left = days; left > 0 && !(date && signal.aborted);) {
      const slice = Math.min(left, this.config.sliceDays), passed = await this.#ask('step', slice, date ? overtime() : signal);
      date = passed.date;
      events.push(...passed.events);
      left -= slice;
    }
    return { date, people: await this.#ask('people', undefined, overtime()), events: events.sort((a, b) => b.importance - a.importance || b.day - a.day) };
  }

  async keep(signal) {
    await this.#ask('keep', undefined, signal);
    this.#end();
  }
}
