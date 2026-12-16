import { IndexedDbDerivedCacheStore } from '../../../../../cache/IndexedDbDerivedCacheStore.js';
import { bakeDigest, propDigest, encodeBake, decodeBake } from './RoomBakeRecord.js';
import { RoomBakeCache } from './RoomBakeCache.js';

/** One outstanding bake per residency worker. Storage failure must never reject a usable room. */
export class RoomBakeStorage {
  memory = new RoomBakeCache();

  constructor(create = maxBytes => new IndexedDbDerivedCacheStore({ databaseName: 'drusniel-room-bakes', maxBytes })) {
    this.create = create;
  }

  async bake(data, generate) {
    if ('props' in data) {
      this.props = data.props;
      this.digest = null;
    }
    const settings = data.lighting?.bounce;
    if (!data.refine || !settings?.cacheBytes || !settings.diskBytes) return this.memory.bake(data, generate);
    const hit = this.memory.bake(data, () => null);
    if (hit) return hit;
    let key, stored;
    try {
      this.store ??= this.create(settings.diskBytes);
      this.digest ??= await propDigest(this.props);
      key = await bakeDigest(data, this.digest);
      const record = await this.store.get(key);
      if (record) stored = await decodeBake(key, record.bytes);
    } catch (error) {
      this.warn(error);
    }
    const value = this.memory.bake(data, () => stored ?? generate());
    if (stored) return { ...value, cacheHit: true, diskHit: true };
    if (key && value.groups) {
      // Pack synchronously before transferring ownership to the render thread.
      encodeBake(key, value).then(bytes => this.store.put(key, bytes)).catch(error => this.warn(error));
    }
    return value;
  }

  warn(error) {
    if (!this.warned) console.warn('Room storage unavailable or stale, using worker bake', error);
    this.warned = true;
  }
}
