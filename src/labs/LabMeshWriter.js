import { LabMeshCodec } from './LabMeshCodec.js';

/** Bytes that may wait to be stored. Past this a lane waits too, which is rarer than it sounds: packing is faster than making. */
const MOST_WAITING = 64 * 2 ** 20;
const spawn = () => new Worker(new URL('./labWriter.worker.js', import.meta.url), { type: 'module' });

/**
 * Stores meshes behind the back of the lane that made them. Without a thread of its own, or once that has died, the lane
 * stores them itself.
 */
export class LabMeshWriter {
  #settings;
  #store;
  #createWorker;
  #worker = null;
  #waiting = 0;
  #room = [];

  constructor(settings, store, { createWorker = typeof Worker === 'undefined' ? null : spawn } = {}) {
    this.#settings = settings;
    this.#store = store;
    this.#createWorker = createWorker;
  }

  /** The arrays are copied before this returns, so they may be given away at once. Resolves when there is room for more. */
  async write(key, meshes, generateMs) {
    if (!this.#open()) {
      await this.#store.write(key, structuredClone(meshes), generateMs);
      return;
    }
    const size = LabMeshCodec.estimateBytes(meshes);
    this.#waiting += size;
    try {
      this.#worker.postMessage({ type: 'write', key, meshes, generateMs, size });
    } catch {
      this.#lose();
      await this.#store.write(key, structuredClone(meshes), generateMs);
      return;
    }
    while (this.#waiting > MOST_WAITING) await new Promise((resolve) => { this.#room.push(resolve); });
  }

  #open() {
    if (this.#worker || !this.#createWorker) return this.#worker;
    try {
      this.#worker = this.#createWorker();
      this.#worker.addEventListener('message', ({ data: { size } }) => this.#free(size));
      this.#worker.addEventListener('error', () => this.#lose());
      this.#worker.addEventListener('messageerror', () => this.#lose());
      this.#worker.postMessage({ type: 'open', cache: this.#settings });
    } catch {
      this.#lose();
    }
    return this.#worker;
  }

  #free(size) {
    this.#waiting = Math.max(0, this.#waiting - size);
    for (const resolve of this.#room.splice(0)) resolve();
  }

  /** What it had not stored is built again on the next visit. */
  #lose() {
    this.#worker?.terminate?.();
    this.#worker = null;
    this.#createWorker = null;
    this.#free(Infinity);
  }
}
