export function assertSettlementBakeCurrent(isCurrent, disposed = false) {
  if (!disposed && isCurrent()) return;
  const error = new Error(disposed ? 'Settlement surface library was disposed.' : 'Settlement surface bake was superseded.');
  error.cancelled = true;
  throw error;
}

/** Serial ownership; a running compile settles before the next bake can start. */
export function createSettlementBakeQueue() {
  let tail = Promise.resolve();
  let closed = false;
  return {
    enqueue(work, isCurrent = () => true) {
      const checkpoint = () => assertSettlementBakeCurrent(() => !closed && isCurrent());
      const result = tail.then(() => {
        checkpoint();
        return work(checkpoint);
      });
      tail = result.catch(() => {});
      return result;
    },
    close() { closed = true; },
  };
}
