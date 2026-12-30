import { createLabMeshStore } from './LabMeshStore.js';

/** Packs and stores what a lane has made, on a thread of its own: packing a house takes about a quarter of the time that making it does. */
let store = null, last = Promise.resolve();

self.onmessage = ({ data: { type, ...message } }) => {
  if (type === 'open') store = createLabMeshStore(message.cache);
  if (type !== 'write') return;
  const { key, meshes, generateMs, size } = message;
  last = last.then(() => store?.write(key, meshes, generateMs)).catch(() => false).then(() => self.postMessage({ size }));
};
