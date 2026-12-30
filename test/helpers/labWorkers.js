/** Lab workers that only write down what they are asked; the test answers for them. */
export function fakeLabWorkers() {
  const workers = [];
  const workerFactory = () => {
    const listeners = new Map();
    const worker = {
      posted: [],
      terminated: false,
      addEventListener(type, listener) { listeners.set(type, listener); },
      postMessage(message) { this.posted.push(message); },
      terminate() { this.terminated = true; },
      emit(type, event) { listeners.get(type)(event); },
      jobs() { return this.posted.filter(({ type }) => type === 'build'); },
      answer(index, reply) { this.emit('message', { data: { id: this.jobs()[index].id, ...reply } }); },
    };
    workers.push(worker);
    return worker;
  };
  return { workers, workerFactory };
}

/** Runs something that is meant to warn. */
export async function quietly(work) {
  const { warn } = console;
  console.warn = () => {};
  try { return await work(); } finally { console.warn = warn; }
}
