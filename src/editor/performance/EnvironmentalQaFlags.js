/** Experimental world QA switches never activate on the WebGL fallback. */
export function environmentalQaFlag(renderer, key, search = typeof window !== 'undefined' ? window.location.search : '') {
  return renderer?.backend?.isWebGPUBackend === true
    && new URLSearchParams(search).get(key) === '1';
}
