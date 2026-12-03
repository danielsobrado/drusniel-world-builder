import { worldExportBlob } from './WorldExportBlob.js';

self.addEventListener('message', ({ data }) => {
  try {
    self.postMessage({ blob: worldExportBlob(data) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
});
