import { resolveAssetUrl } from '../assets/assetUrl.js';

export const WORLD_SIM_SCHEMA = 'drusniel-world-sim-game-export';
export const WORLD_SIM_VERSION = 1;

const fetchJson = url => fetch(url).then(response => (response.ok ? response.json() : null));

/**
 * The World Simulator's named people (`world-simulator`, its game export), per settlement.
 * Nothing loads at startup: the small index is fetched the first time a settlement is in
 * range, and a settlement's file when the player approaches it. Until it arrives, and for
 * a settlement the export does not cover, residents stay the cosmetic ones.
 *
 * With `live` (WorldSimulatorClient) the people are the running simulator's where it has a game of its own, and the
 * export on disk otherwise. Sleeping hands in newer ones (`adopt`).
 *
 * Settlements join on the Azgaar burg number (`settlement.id` here, `sourceId` there).
 */
export class WorldSimRoster {
  constructor({ baseUrl, settings, load = fetchJson, live = null }) {
    Object.assign(this, { baseUrl, settings, load, live });
    this.documents = null;           // by file name, where the people came all at once from the simulator
    this.index = undefined;          // undefined: not asked; null: no usable export; object once loaded
    this.files = new Map();          // sourceId -> document, or a pending promise, or null
    this.revision = 0;               // bumps when anything arrives, so callers rebuild what they cached
    this.warned = false;
  }
  url(name) {
    return resolveAssetUrl(this.baseUrl, `${this.settings.path.replace(/\/$/, '')}/${name}`);
  }
  usable(document) {
    if (document?.schema === WORLD_SIM_SCHEMA && document.version === WORLD_SIM_VERSION) return true;
    if (document && !this.warned) { this.warned = true; console.warn('World Simulator export has an unknown schema or version; ignored.'); }
    return false;
  }
  arrive(task, apply) {
    task.catch(() => null).then(value => { apply(value); this.revision++; });
  }
  /** Takes the simulator's people, `{ index, files }`, in place of those there were. */
  adopt({ index, files }) {
    if (!this.usable(index)) return;
    Object.assign(this, { index, documents: files });
    this.files.clear();
    this.revision++;
  }
  async first() {
    const people = await this.live?.current();
    if (this.documents) return;      // one has slept meanwhile
    if (people && this.usable(people.index)) { this.adopt(people); return; }
    const index = await this.load(this.url('index.json'));
    if (!this.documents) this.index = this.usable(index) ? index : null;
  }
  /** The settlement's document when loaded; starts loading it otherwise. */
  settlement(sourceId) {
    if (!this.settings.enabled) return null;
    if (this.index === undefined) {
      this.index = null;            // asked once: a missing export leaves the cosmetic residents for the session
      this.arrive(this.first(), () => {});
      return null;
    }
    if (!this.index) return null;
    const known = this.files.get(sourceId);
    if (known !== undefined) return known instanceof Promise ? null : known;
    const listed = this.index.settlements.find(entry => entry.sourceId === sourceId);
    if (!listed) { this.files.set(sourceId, null); return null; }
    if (this.documents) {
      const document = this.documents[listed.file];
      this.files.set(sourceId, this.usable(document) ? document : null);
      return this.files.get(sourceId);
    }
    const task = this.load(this.url(listed.file));
    this.files.set(sourceId, task);
    this.arrive(task, value => {
      if (this.files.get(sourceId) !== task) return;      // dropped while loading
      this.files.set(sourceId, this.usable(value) && value.sourceId === sourceId ? value : null);
    });
    return null;
  }
  /** Keeps only the settlements still in range, so travelling the world cannot grow the cache. */
  retain(sourceIds) {
    for (const id of this.files.keys()) if (!sourceIds.has(id)) this.files.delete(id);
  }
}
