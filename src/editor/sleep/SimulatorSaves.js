const DATABASE = 'drusniel-world-sim', VERSION = 1, STORE = 'saves', SCHEMA = 1;
const PREVIOUS = ':previous', PEOPLE = ':people';

const through = (bytes, stream) => new Response(new Blob([bytes]).stream().pipeThrough(stream));
const zip = async (value) => new Uint8Array(await through(JSON.stringify(value), new CompressionStream('gzip')).arrayBuffer());
const unzip = (bytes) => through(bytes, new DecompressionStream('gzip')).json();
const answerOf = (request) => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });

/**
 * Scenarios of the World Simulator that runs in the page, each with the one before it, and its people as the game last
 * saw them. These are saves, not a cache: nothing here can be made again.
 */
export class SimulatorSaves {
  #open = null;

  constructor({ factory = globalThis.indexedDB, now = Date.now } = {}) {
    Object.assign(this, { factory, now });
  }

  #database() {
    this.#open ??= new Promise((resolve, reject) => {
      const request = this.factory.open(DATABASE, VERSION);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => { request.result.onversionchange = () => { request.result.close(); this.#open = null; }; resolve(request.result); };
      request.onerror = () => reject(request.error);
    }).catch((error) => { this.#open = null; throw error; });
    return this.#open;
  }

  async #get(key) {
    const database = await this.#database(), record = await answerOf(database.transaction(STORE).objectStore(STORE).get(key));
    return record?.schema === SCHEMA ? record : null;
  }

  /** The people of a scenario as they were kept with it, or null. */
  async people(id) {
    const record = await this.#get(id + PEOPLE);
    return record ? unzip(record.bytes) : null;
  }

  /** What was kept of a scenario, the newest first, each with `read` for the save itself: that may fail where another does not. */
  async *scenarios(id) {
    for (const key of [id, id + PREVIOUS]) {
      const record = await this.#get(key);
      if (record) yield { day: record.day, newest: key === id, read: () => unzip(record.bytes) };
    }
  }

  /**
   * Keeps a scenario and its people together, and the one it follows for when it cannot be read: all of it, or nothing.
   * @param {string} id
   * @param {{ save: object, people: object, about: object }} what `about` tells one save from another without reading it
   */
  async keep(id, { save, people, about }) {
    const savedAt = this.now(), [scenario, cast] = await Promise.all([zip(save), zip(people)]), database = await this.#database();
    const transaction = database.transaction(STORE, 'readwrite'), store = transaction.objectStore(STORE);
    const done = new Promise((resolve, reject) => { transaction.oncomplete = () => resolve(); transaction.onabort = () => reject(transaction.error); transaction.onerror = () => reject(transaction.error); });
    const last = store.get(id);
    last.onsuccess = () => {
      if (last.result) store.put(last.result, id + PREVIOUS);
      store.put({ schema: SCHEMA, ...about, savedAt, bytes: scenario }, id);
      store.put({ schema: SCHEMA, savedAt, bytes: cast }, id + PEOPLE);
    };
    await done;
  }
}
