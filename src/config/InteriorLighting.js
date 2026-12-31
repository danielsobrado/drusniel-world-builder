let settings;

export function registerInteriorLighting(config, search) {
  const mode = search.get('interiorGI') ?? (search.has('qaVisual') ? 'off' : config.mode);
  const { landmarks: l, baseFill, atlasSide } = config;
  if (!Number.isInteger(atlasSide) || atlasSide < 16 || atlasSide > 1024 || atlasSide % 2
    || !Number.isInteger(config.atlasRowsPerLayer) || config.atlasRowsPerLayer < 4
    || config.atlasRowsPerLayer >= atlasSide || atlasSide % config.atlasRowsPerLayer !== 0
    || !(config.highlightGain >= 0 && config.highlightGain <= 4)
    || !(baseFill >= 0 && baseFill <= 1) || !Array.isArray(l.kinds)
    || ![l.maxVertices, l.updateBytes, l.secondaryRays].every(v => Number.isSafeInteger(v) && v > 0)
    || !(l.secondaryPatch > 0 && l.secondaryGain >= 0 && l.secondaryGain <= 1)
    || l.probeGrid.length !== 3 || !l.probeGrid.every(n => Number.isInteger(n) && n >= 2 && n <= 8)) {
    throw new Error('Invalid interior lighting profile');
  }
  const t = config.transport;
  const triple = a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);
  if (t && (!triple(t.grid) || !t.grid.every(n => Number.isInteger(n) && n >= 2 && n <= 8)
    || !Number.isInteger(t.shadowSide) || t.shadowSide < 32 || t.shadowSide > 256
    || typeof t.meshShadows !== 'boolean' || !Number.isInteger(t.traversalLimit)
    || t.traversalLimit < 32 || t.traversalLimit > 512
    || !(t.directionalBounce >= 0 && t.directionalBounce <= 1)
    || !(t.bias > 0 && t.bias < t.softness)
    || !(t.emitterRadius > 0 && t.emitterRadius < t.softness)
    || !(t.specularGain >= 0 && t.specularGain <= 1)
    || !triple(t.hand) || !triple(t.colour) || !t.colour.every(v => v >= 0 && v <= 1)
    || ![t.range, t.power, t.softness, t.threshold, t.edge, t.indirect].every(v => Number.isFinite(v) && v > 0))) {
    throw new Error('Invalid room transport profile');
  }
  settings = ['base', 'nearby', 'landmark'].includes(mode)
    ? { ...config, mode, torch: search.get('interiorTorch') === '1',
      transport: search.get('interiorTransport') === '0' ? null : t && { ...t,
        meshShadows: t.meshShadows && search.get('interiorMeshShadows') !== '0' }, gpu: search.get('interiorFade') !== 'cpu' } : null;
}

export function interiorLighting() {
  return settings;
}
