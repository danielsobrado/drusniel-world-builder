import { worldExportBlob } from './WorldExportBlob.js';

export { worldExportBlob };

export async function prepareWorldExport(document, { workerFactory = null } = {}) {
  if (!workerFactory && typeof Worker !== 'function') return worldExportBlob(document);
  let worker;
  try {
    worker = workerFactory ? workerFactory()
      : new Worker(new URL('./worldExport.worker.js', import.meta.url), { type: 'module' });
    return await new Promise((resolve, reject) => {
      worker.addEventListener('message', ({ data }) => {
        if (data?.error) reject(new Error(data.error));
        else if (data?.blob instanceof Blob) resolve(data.blob);
        else reject(new Error('World export worker returned an invalid document.'));
      }, { once: true });
      for (const type of ['error', 'messageerror']) {
        worker.addEventListener(type, event => {
          event.preventDefault?.();
          reject(new Error(event.message || 'World export worker failed.'));
        }, { once: true });
      }
      worker.postMessage(document);
    });
  } finally {
    worker?.terminate();
  }
}
