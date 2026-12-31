/** Counts API calls from renderer construction through report publication, without mapping any data. */
export function gpuTransferAudit(search = globalThis.location?.search) {
  const params = new URLSearchParams(search);
  if (params.get('auditTransfers') !== '1' || !params.has('qa')) return null;

  const counts = { readMaps: 0, requestedBytes: 0, timestampResolves: 0, completionRequests: 0,
    pixelReads: 0, bufferReads: 0 };
  const missing = [], restore = [], callers = [];
  function hook(target, name, observe) {
    const descriptor = target && Object.getOwnPropertyDescriptor(target, name);
    if (typeof descriptor?.value !== 'function' || !descriptor.configurable) { missing.push(name); return; }
    const wrapped = function (...args) {
      observe(this, args);
      return Reflect.apply(descriptor.value, this, args);
    };
    try {
      Object.defineProperty(target, name, { ...descriptor, value: wrapped });
      restore.push(() => {
        if (target[name] === wrapped) Object.defineProperty(target, name, descriptor);
      });
    } catch { missing.push(name); }
  }
  function record(key) {
    counts[key]++;
    if (callers.length < 8) callers.push({ key, stack: new Error().stack?.split('\n').slice(3, 9).join('\n') });
  }
  if (globalThis.GPUBuffer) {
    hook(globalThis.GPUBuffer.prototype, 'mapAsync', (buffer, [mode, offset = 0, bytes]) => {
      if (!(mode & GPUMapMode.READ)) return;
      record('readMaps');
      counts.requestedBytes += bytes ?? Math.max(0, buffer.size - offset);
    });
    hook(globalThis.GPUCommandEncoder?.prototype, 'resolveQuerySet', (_, [set]) => {
      if (set?.type === 'timestamp') record('timestampResolves');
    });
    hook(globalThis.GPUQueue?.prototype, 'onSubmittedWorkDone', () => { counts.completionRequests++; });
  } else missing.push('WebGPU');
  for (const api of [globalThis.WebGLRenderingContext, globalThis.WebGL2RenderingContext]) {
    if (!api) continue;
    hook(api.prototype, 'readPixels', () => record('pixelReads'));
    if (api === globalThis.WebGL2RenderingContext) hook(api.prototype, 'getBufferSubData', () => record('bufferReads'));
  }
  return {
    snapshot() {
      const reads = counts.readMaps + counts.timestampResolves + counts.pixelReads + counts.bufferReads;
      return { ...counts, missing: [...missing], callers: [...callers], scope: 'current page realm',
        verdict: reads ? 'reads observed' : missing.length ? 'incomplete' : 'no reads observed' };
    },
    dispose() { while (restore.length) restore.pop()(); },
  };
}
