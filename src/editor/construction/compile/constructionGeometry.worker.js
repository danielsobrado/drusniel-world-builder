import { constructionGeometryBuffers } from './ConstructionGeometryCodec.js';
import { wallGenerator } from './wallGenerators.js';

self.addEventListener('message', ({ data }) => {
  const { id, request, generator } = data;
  try {
    const startedAt = performance.now();
    const product = wallGenerator(generator).build(request);
    const durationMs = performance.now() - startedAt;
    self.postMessage({ id, product, durationMs }, constructionGeometryBuffers(product));
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
});
