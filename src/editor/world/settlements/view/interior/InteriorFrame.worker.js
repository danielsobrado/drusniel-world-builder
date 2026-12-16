import { bakeRoomUpdate } from './InteriorFrameBake.js';
import { batchBuffers } from './InteriorTransfer.js';

let props = null;
self.onmessage = ({ data }) => {
  const { token } = data;
  try {
    if ('props' in data) props = data.props;
    const start = performance.now();
    const { groups, channels } = bakeRoomUpdate(data, props);
    self.postMessage({ token, groups, channels, ms: performance.now() - start }, batchBuffers([...(groups ?? []), ...(channels ?? [])]));
  } catch (error) {
    self.postMessage({ token, error: String(error) });
  }
};
