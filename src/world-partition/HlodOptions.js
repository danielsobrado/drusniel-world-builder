const switches = ['demandHorizon', 'backdropWorker', 'publishedHandoff', 'bakedMaterials', 'regional', 'adaptive'];

export function resolveHlodOptions(input = {}) {
  const options = { ...input };
  for (const key of switches) {
    options[key] ??= false;
    if (typeof options[key] !== 'boolean') throw new TypeError(`Invalid HLOD switch: ${key}`);
  }
  const check = (key, min, max, integer = false) => {
    const n = options[key];
    if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
      throw new RangeError(`Invalid HLOD option: ${key}`);
    }
  };
  if (options.publishedHandoff) check('rockIndexRatio', 0.1, 1);
  if (options.regional) {
    check('regionMeters', 1024, 4096, true);
    check('samplesPerSide', 2, 16, true);
    check('outerMeters', options.regionMeters, 24000);
    check('residentLimit', 1, 256, true);
    check('horizonFadeMeters', 1, options.outerMeters);
    check('minPixels', 0, 10);
    check('forestThreshold', 0, 1);
    check('cliffSlope', 0, 1);
    check('sliceMs', 0.05, 4);
  }
  if (options.adaptive) {
    check('frameTargetMs', 5, 100);
    check('maxErrorScale', 1, 3);
    check('responseFrames', 2, 240, true);
  }
  return Object.freeze(options);
}

export function selectHlodOptions(options, selection) {
  if (selection === null) return options;
  const keys = selection === 'all' ? switches : selection === 'none' ? [] : selection.split(',');
  for (const key of keys) {
    if (!switches.includes(key)) throw new TypeError(`Unknown HLOD option: ${key}`);
  }
  return resolveHlodOptions({ ...options, ...Object.fromEntries(switches.map(key => [key, keys.includes(key)])) });
}
