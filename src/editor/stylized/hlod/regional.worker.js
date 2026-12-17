import { buildRegion } from './RegionalGeometry.js';

self.onmessage = ({ data }) => {
  const start = performance.now();
  const mesh = buildRegion(data);
  const generateMs = performance.now() - start;
  const buffers = Object.values(mesh ?? {}).filter(ArrayBuffer.isView).map(value => value.buffer);
  self.postMessage({ mesh, generateMs }, buffers);
};
