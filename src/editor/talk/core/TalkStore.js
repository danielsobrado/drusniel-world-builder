export const TALK_EVENT = 'world:talk';

const browserStorage = () => {
  try { return globalThis.localStorage ?? null; } catch { return null; }
};

/** Whether the player wants to talk with townspeople, and what has been downloaded for it. */
export class TalkStore {
  /**
   * @param {object} options
   * @param {object} options.config config/talk.yaml
   * @param {?Storage} [options.storage]
   * @param {?CacheStorage} [options.caches]
   * @param {EventTarget} [options.target] is told when the setting changes
   */
  constructor({ config, storage = browserStorage(), caches = globalThis.caches ?? null, target = globalThis }) {
    Object.assign(this, { config, storage, caches, target });
  }

  #read(key) {
    try { return this.storage?.getItem(key) ?? null; } catch { return null; }
  }

  #write(key, value) {
    try {
      if (value === null) this.storage?.removeItem(key);
      else this.storage?.setItem(key, value);
    } catch { /* Private windows keep nothing. */ }
  }

  get enabled() {
    return this.#read(this.config.storage.enabled) === 'true';
  }

  setEnabled(enabled) {
    this.#write(this.config.storage.enabled, String(enabled));
    this.target.dispatchEvent(new CustomEvent(TALK_EVENT, { detail: enabled }));
  }

  /** @param {(enabled: boolean) => void} listener @returns {() => void} stops listening */
  subscribe(listener) {
    const follow = ({ detail }) => listener(detail);
    this.target.addEventListener(TALK_EVENT, follow);
    return () => this.target.removeEventListener(TALK_EVENT, follow);
  }

  /** Whether anything of a model is kept here, a download broken off included. */
  async holdsAnything() {
    if (!this.caches) return false;
    return (await Promise.all(this.config.caches.map((name) => this.caches.has(name)))).includes(true);
  }

  /** Whether the whole model is here, so that loading it downloads nothing. */
  async isDownloaded() {
    return this.#read(this.config.storage.downloaded) === this.config.model.id && this.holdsAnything();
  }

  markDownloaded() {
    this.#write(this.config.storage.downloaded, this.config.model.id);
  }

  async removeDownload() {
    this.#write(this.config.storage.downloaded, null);
    if (this.caches) await Promise.all(this.config.caches.map((name) => this.caches.delete(name)));
  }
}
