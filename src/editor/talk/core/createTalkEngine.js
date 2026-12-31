const startWorker = () => new Worker(new URL('./talk.worker.js', import.meta.url), { type: 'module', name: 'townsperson-talk' });

/**
 * The language model in a worker of its own. The library and the model come with the worker, so nothing of them loads before
 * this is called, and ending the worker gives all their memory back.
 * @param {Worker} [worker]
 */
export function createTalkEngine(worker = startWorker()) {
  let task = null;
  const settle = (how, value) => {
    const ended = task;
    task = null;
    ended?.[how](value);
  };
  worker.onmessage = ({ data: { kind, value } }) => {
    if (kind === 'part') task?.onPart(value);
    else if (kind === 'done') settle('resolve', value);
    else settle('reject', new Error(value));
  };
  worker.onerror = ({ message }) => settle('reject', new Error(message || 'The language model could not start.'));
  const ask = (kind, value, onPart) => new Promise((resolve, reject) => {
    task = { resolve, reject, onPart };
    worker.postMessage({ kind, value });
  });
  return {
    /** @param {{ id: string }} model @param {(share: number) => void} onProgress from 0 to 1 */
    load: (model, onProgress) => ask('load', { id: model.id }, onProgress),
    /**
     * @param {{ messages: object[], maxTokens: number, temperature: number }} request
     * @param {(text: string) => void} onText everything said so far
     * @returns {Promise<{ text: string, cutOff: boolean }>}
     */
    reply: (request, onText) => ask('reply', request, onText),
    dispose() {
      worker.terminate();
      settle('reject', new Error('The conversation has ended.'));
    },
  };
}
