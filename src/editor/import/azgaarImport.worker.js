import { prepareAzgaarImport } from './PrepareAzgaarImport.js';

self.addEventListener('message', async (event) => {
  const {
    id,
    document,
    config,
    options,
  } = event.data ?? {};
  try {
    self.postMessage({ id, world: await prepareAzgaarImport(document, config, options) });
  } catch (error) {
    self.postMessage({
      id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});
