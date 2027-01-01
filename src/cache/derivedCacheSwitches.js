/**
 * The `derivedCache` block with its switches in the address applied.
 *
 * @param {object} [config] `derivedCache` of editor.config.yaml
 * @param {string} [search] `?ddc=0|1` turns the cache off or on; `?cacheWriteQueue=0` keeps no finished page waiting
 */
export function applyDerivedCacheSwitches(config, search = '') {
  if (!config) return undefined;
  const params = new URLSearchParams(search), ddc = params.get('ddc');
  const enabled = ddc === '0' || ddc === 'false' ? false : ddc === '1' || ddc === 'true' ? true : config.enabled;
  const concurrency = params.get('cacheWriteQueue') === '0' ? { ...config.concurrency, maxQueuedWriteBytes: 0 } : config.concurrency;
  return { ...config, enabled, concurrency };
}
