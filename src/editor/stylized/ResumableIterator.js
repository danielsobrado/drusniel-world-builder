/** A dependency is pending: yield this value to stop polling until the next frame. */
export const ITERATOR_PENDING = Symbol('iterator-pending');
export const MAX_BUDGETED_ITERATOR_STEPS = 64;
/** While a load is boosted, the time budget ends a turn; this only bounds one whose clock stands still. */
export const MAX_LOADING_ITERATOR_STEPS = 65536;

let budgetedSteps = MAX_BUDGETED_ITERATOR_STEPS;
/** Set by the frame budget with its boost: at 64 steps a frame, a cheap rebuild left most of a load's budget unused. */
export function setIteratorLoading(active) {
  budgetedSteps = active ? MAX_LOADING_ITERATOR_STEPS : MAX_BUDGETED_ITERATOR_STEPS;
}

/** A factory is invoked on the first budgeted step, never on a lookup. */
export function createIteratorBuilder(factory) {
  let iterator = null;
  let result = null;
  let progress = 0;
  return {
    get progress() { return progress; },
    get done() { return result !== null; },
    cancel() { iterator?.return?.(); iterator = null; },
    step({ shouldYield = null, maxSteps = shouldYield ? budgetedSteps : Infinity } = {}) {
      if (result !== null) return result;
      if (shouldYield?.()) return null;
      iterator ??= factory();
      let steps = 0;
      while (steps++ < maxSteps && !shouldYield?.()) {
        const next = iterator.next();
        if (next.value === ITERATOR_PENDING) return null;
        progress += 1;
        if (next.done) {
          result = next.value;
          return result;
        }
      }
      return null;
    },
  };
}

export function completeIterator(iterator) {
  let next = iterator.next();
  while (!next.done) next = iterator.next();
  return next.value;
}
