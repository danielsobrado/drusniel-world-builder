import { LabError } from './LabError.js';

const spawn = () => new Worker(new URL('./simulator.worker.js', import.meta.url), { type: 'module' });

/**
 * A thread with the Population Simulator on it (simulatorScenario.js says what it can be asked). It takes some hundred
 * megabytes while it lives, so whoever starts one ends it.
 *
 * @param {{ workerFactory?: () => Worker }} [options]
 * @returns {{ ask: (method: string, argument?: unknown) => Promise<any>, dispose: () => void }}
 */
export function connectSimulator({ workerFactory = spawn } = {}) {
  const worker = workerFactory(), waiting = new Map();
  let next = 0;
  const fail = (error) => {
    for (const { reject } of waiting.values()) reject(error);
    waiting.clear();
  };
  worker.onmessage = ({ data: { id, result, error } }) => {
    const call = waiting.get(id);
    waiting.delete(id);
    if (error) call?.reject(new LabError('generation_failed', 'simulator', error));
    else call?.resolve(result);
  };
  worker.onerror = ({ message }) => fail(new LabError('worker_failed', 'simulator', message || 'The simulator could not be started.'));
  worker.onmessageerror = () => fail(new LabError('worker_failed', 'simulator', 'An answer of the simulator could not be read.'));
  return {
    ask: (method, argument) => new Promise((resolve, reject) => {
      waiting.set(next, { resolve, reject });
      worker.postMessage({ id: next, method, argument });
      next += 1;
    }),
    dispose: () => {
      worker.terminate();
      fail(new LabError('disposed', 'simulator', 'The simulator was ended.'));
    },
  };
}
