import { SimulationHost } from '@drusniel/population-simulator';

/** Not everything that happens gets about. */
const SECRET = 'private';

/** The text of one map of the library, by its id in the manifest. */
async function fetchMap(manifestUrl, id) {
  const read = async (url) => { const response = await fetch(url); if (!response.ok) throw new Error(`${url} answered ${response.status}.`); return response; };
  const { maps } = await (await read(manifestUrl)).json(), entry = maps.find((map) => map.id === id);
  if (!entry) throw new Error(`The map library has no ${id}.`);
  return { name: entry.name, text: await (await read(new URL(entry.url, manifestUrl))).text() };
}

/** One scenario of the Population Simulator from its save to its next one, for a worker to answer with. */
export class SimulatorScenario {
  #host = new SimulationHost();
  #world = null;

  /** @param {{ saves: import('../editor/sleep/SimulatorSaves.js').SimulatorSaves, readMap?: typeof fetchMap }} options */
  constructor({ saves, readMap = fetchMap }) {
    Object.assign(this, { saves, readMap });
  }

  /** Goes on with the newest save that can be read, or begins anew. @returns {Promise<'found' | 'older' | 'created'>} */
  async open({ scenario: { id, name, seed, scope }, map, changes = {}, maps }) {
    const { name: mapName, text } = await this.readMap(maps, map);
    this.#world = this.#host.loadWorld(text, { mapId: map, name: mapName }).identity;
    for await (const { day, newest, read } of this.saves.scenarios(id)) {
      try {
        this.#host.load(await read());
        return newest ? 'found' : 'older';
      } catch (error) {
        console.warn(`The World Simulator could not read its save of day ${day}: ${error.message}`);
      }
    }
    this.#host.create({ id, name, seed, scope, changes });
    return 'created';
  }

  tell({ slain, evidence, met }) {
    this.#host.outlaws({ slain, evidence });
    if (met.length > 0) this.#host.meet(met);
    return { slain: true, met: true };
  }

  step(days) {
    const { frames, overview: { date } } = this.#host.step(days);
    const events = frames.flatMap((frame) => frame.events).filter(({ visibility }) => visibility !== SECRET);
    return { date, events: events.map(({ day, kind, importance, summary }) => ({ day, kind, importance, message: summary })) };
  }

  people() {
    return this.#host.exportGame();
  }

  async keep() {
    const save = this.#host.save(), { version: stateSchema, id, state: { date: { day } } } = save;
    await this.saves.keep(id, { save, people: this.people(), about: { stateSchema, mapFingerprint: this.#world.sourceFingerprint, day } });
  }
}
