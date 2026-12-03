import { buildConstructionGeometry } from './buildConstructionGeometry.js';
import { constructionGeometryBuffers } from './ConstructionGeometryCodec.js';

self.addEventListener('message', ({ data }) => {
  const { id, request } = data;
  try {
    const startedAt = performance.now();
    const product = buildConstructionGeometry(request);
    const durationMs = performance.now() - startedAt;
    self.postMessage({ id, product, durationMs }, constructionGeometryBuffers(product));
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
});
