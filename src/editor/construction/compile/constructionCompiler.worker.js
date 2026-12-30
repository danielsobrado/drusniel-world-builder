import { compileConstructionPlan } from './compileConstructionPlan.js';
import { wallGenerator } from './wallGenerators.js';

self.addEventListener('message', ({ data }) => {
  const { requestId, record, options, generator } = data;
  try {
    self.postMessage({
      requestId,
      plan: compileConstructionPlan(record, options, wallGenerator(generator).plan),
    });
  } catch (error) {
    self.postMessage({
      requestId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});
