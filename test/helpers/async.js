/**
 * Shared async settling for tests: let queued promise work run to completion
 * without real timers, so assertions see the state after the dust settles.
 */

/** Yield to the event loop once: drains microtasks and immediates alike. */
export const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Drain a bounded chain of microtasks only, without leaving the current turn. */
export async function settleMicrotasks(turns = 6) {
  for (let i = 0; i < turns; i++) await Promise.resolve();
}
