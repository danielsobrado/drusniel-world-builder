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

/**
 * Poll until `condition` holds, instead of sleeping a fixed guess at how long
 * async work takes. Returns the condition's truthy value; throws on timeout
 * so a stuck system fails loudly rather than asserting against stale state.
 */
export async function waitFor(condition, { timeoutMs = 2000, intervalMs = 1, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = condition();
    if (value) return value;
    if (Date.now() >= deadline) throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}
