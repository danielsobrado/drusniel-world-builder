import { PerfCounters } from '../editor/performance/qa/PerfCounters.js';
import { createLabMeshStore } from './LabMeshStore.js';
import { LabMeshWriter } from './LabMeshWriter.js';
import { partBuffers } from './labMesh.js';
import { runLabJob } from './runLabJob.js';

/** One of the threads that build for `createLabBuilder`: its jobs one after another, in the order they come. */
let cache = null, last = Promise.resolve();

function open(settings, touchDelayMs) {
  const store = settings && createLabMeshStore(settings, { touchDelayMs });
  if (!store) return null;
  const writer = new LabMeshWriter(settings, store);
  return { read: store.read, write: (...made) => writer.write(...made) };
}

async function answer({ id, ...job }, queuedAt) {
  const laneWaitMs = performance.now() - queuedAt;
  const lookup = PerfCounters.get('ddcLookupMs'), decode = PerfCounters.get('ddcDecodeMs');
  try {
    const { meshes, keep, ...times } = await runLabJob(job, { store: cache });
    // The bytes are copied first: the transfer takes the arrays with it.
    const kept = keep();
    const lookupMs = PerfCounters.get('ddcLookupMs') - lookup, decodeMs = PerfCounters.get('ddcDecodeMs') - decode;
    self.postMessage({ id, meshes, ...times, lookupMs, decodeMs, laneWaitMs }, [...partBuffers(meshes.flatMap(({ parts }) => parts))]);
    await kept;
  } catch ({ code, lab, message }) {
    self.postMessage({ id, error: { code, lab, message } });
  }
}

self.onmessage = ({ data: { type, ...message } }) => {
  if (type === 'open') cache = open(message.cache, message.touchDelayMs);
  if (type === 'build') {
    const queuedAt = performance.now();
    last = last.then(() => answer(message, queuedAt));
  }
};
