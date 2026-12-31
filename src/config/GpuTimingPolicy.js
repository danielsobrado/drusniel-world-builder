/** Only explicit diagnostics may ask the device for timestamp queries. */
export function gpuTimingRequested(search = globalThis.location?.search) {
  const params = new URLSearchParams(search);
  return params.get('gpuTimings') === '1' && (params.has('qa') || params.get('qaVisual') === '1');
}
