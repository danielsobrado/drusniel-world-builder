import { RoomBakeCache } from './RoomBakeCache.js';
import { bakeRoomUpdate } from './InteriorFrameBake.js';
import { batchBuffers } from './InteriorTransfer.js';

const cache = new RoomBakeCache();
let props = null;
self.onmessage = ({ data }) => {
  const { token } = data;
  try {
    if ('props' in data) props = data.props;
    const start = performance.now();
    const { groups, channels, cacheHit = false } = cache.bake(data, () => bakeRoomUpdate(data, props));
    self.postMessage({ token, groups, channels, cacheHit, cacheBytes: cache.bytes, ms: performance.now() - start }, batchBuffers([...(groups ?? []), ...(channels ?? [])]));
  } catch (error) {
    self.postMessage({ token, error: String(error) });
  }
};
