import { bakeFrame } from './InteriorFrameBake.js';

let props = null;
self.onmessage = ({ data }) => {
  const { token } = data;
  try {
    if ('props' in data) props = data.props;
    const start = performance.now();
    const groups = bakeFrame(data, props);
    const buffers = [];
    for (const group of groups ?? []) {
      for (const field of Object.values(group)) if (ArrayBuffer.isView(field)) buffers.push(field.buffer);
    }
    self.postMessage({ token, groups, ms: performance.now() - start }, buffers);
  } catch (error) {
    self.postMessage({ token, error: String(error) });
  }
};
