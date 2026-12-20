import { craftStats } from '../../../../craft/RoomCraft.js';
import { RoomBakeStorage } from './RoomBakeStorage.js';
import { bakeRoomUpdate } from './InteriorFrameBake.js';
import { batchBuffers } from './InteriorTransfer.js';

const cache = new RoomBakeStorage();
let props = null;
self.onmessage = async ({ data }) => {
  const { token } = data;
  try {
    if ('props' in data) props = data.props;
    const start = performance.now();
    const { groups, channels, cacheHit = false, diskHit = false } = await cache.bake(data, () => bakeRoomUpdate(data, props));
    self.postMessage({ token, groups, channels, craft: craftStats(), cacheHit, diskHit, cacheBytes: cache.memory.bytes, ms: performance.now() - start }, batchBuffers([...(groups ?? []), ...(channels ?? [])]));
  } catch (error) {
    self.postMessage({ token, error: String(error) });
  }
};
