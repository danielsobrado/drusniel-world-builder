/** r187 compute() is asynchronous before initialization and a no-op on device loss. */
export function canSubmitSynchronousCompute(renderer) {
  return typeof renderer?.compute === 'function'
    && renderer._isDeviceLost !== true
    && renderer.hasInitialized?.() !== false;
}

export function submitSynchronousCompute(renderer, nodes) {
  if (!canSubmitSynchronousCompute(renderer)) throw new Error('Compute renderer is not ready.');
  const backend = renderer.backend;
  const device = backend?.device;
  const result = renderer.compute(nodes);
  if (result && typeof result.then === 'function') {
    // Unexpected backend contract; consume rejection without publishing the result.
    void Promise.resolve(result).catch(error => console.error('Unexpected asynchronous compute failed.', error));
    throw new Error('Compute submission unexpectedly returned a promise.');
  }
  if (!canSubmitSynchronousCompute(renderer) || renderer.backend !== backend || backend?.device !== device) {
    throw new Error('Compute renderer changed during submission.');
  }
}
