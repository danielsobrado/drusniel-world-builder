import { createLabMeshStore } from './LabMeshStore.js';
import { LabMeshWriter } from './LabMeshWriter.js';
import { partBuffers } from './labMesh.js';
import { runLabJob } from './runLabJob.js';

/** One of the threads that build for `createLabBuilder`: its jobs one after another, in the order they come. */
let cache = null, last = Promise.resolve();

function open(settings) {
  const store = settings && createLabMeshStore(settings);
  if (!store) return null;
  const writer = new LabMeshWriter(settings, store);
  return { read: store.read, write: (...made) => writer.write(...made) };
}

async function answer({ id, ...job }) {
  try {
    const { meshes, keep, ...times } = await runLabJob(job, { store: cache });
    // The bytes are copied first: the transfer takes the arrays with it.
    const kept = keep();
    self.postMessage({ id, meshes, ...times }, [...partBuffers(meshes.flatMap(({ parts }) => parts))]);
    await kept;
  } catch ({ code, lab, message }) {
    self.postMessage({ id, error: { code, lab, message } });
  }
}

self.onmessage = ({ data: { type, ...message } }) => {
  if (type === 'open') cache = open(message.cache);
  if (type === 'build') last = last.then(() => answer(message));
};
