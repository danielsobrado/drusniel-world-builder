/** Serializes writes to the same key without blocking other keys. */
export class KeyedStorageOperations {
  constructor() {
    this.pending = new Map();
  }

  run(key, operation) {
    const previous = this.pending.get(key);
    const task = previous ? previous.then(operation, operation) : operation();
    const tail = Promise.resolve(task).finally(() => {
      if (this.pending.get(key) === tail) this.pending.delete(key);
    });
    this.pending.set(key, tail);
    return tail;
  }
}
