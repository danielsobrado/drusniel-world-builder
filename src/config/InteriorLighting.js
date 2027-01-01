let settings;

export function registerInteriorLighting(config, search) {
  const mode = search.get('interiorGI') ?? (search.has('qaVisual') ? 'off' : config.mode);
  const { landmarks: l, baseFill, atlasSide } = config;
  if (!Number.isInteger(atlasSide) || atlasSide < 16 || atlasSide > 1024 || atlasSide % 2
    || !Number.isInteger(config.atlasRowsPerLayer) || config.atlasRowsPerLayer < 4
    || config.atlasRowsPerLayer >= atlasSide || atlasSide % config.atlasRowsPerLayer !== 0
    || !(config.highlightGain >= 0 && config.highlightGain <= 4)
    || !(baseFill >= 0 && baseFill <= 1) || !Array.isArray(l.kinds)
    || ![config.updateBytes, l.maxVertices, l.secondaryRays].every(v => Number.isSafeInteger(v) && v > 0)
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
    || (t.scatter !== undefined && !(Number.isFinite(t.scatter) && t.scatter >= 0 && t.scatter <= 1))
    || !(t.specularGain >= 0 && t.specularGain <= 1)
    || !triple(t.hand) || !triple(t.colour) || !t.colour.every(v => v >= 0 && v <= 1)
    || ![t.range, t.power, t.softness, t.threshold, t.edge, t.indirect].every(v => Number.isFinite(v) && v > 0))) {
    throw new Error('Invalid room transport profile');
  }
  const a = config.atmosphere;
  const bounded = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const positive = v => Number.isFinite(v) && v > 0;
  const age = config.ageing;
  if (age && (!bounded(age.side, 32, 256)
    || ![age.cell, age.clearance, age.pathWidth, age.contactRadius, age.dampHeight, age.sootWidth, age.chipSize].every(positive)
    || ![age.soot, age.grime, age.polish, age.damp, age.chipRate].every(v => Number.isFinite(v) && v >= 0 && v <= 1))) {
    throw new Error('Invalid room ageing profile');
  }
  const map = config.shellMap;
  if (map) {
    const { bake, relief, daylight, sheen } = map;
    if (!bounded(bake.side, 64, 512) || !bounded(bake.samples, 1, 64) || !bounded(bake.bounceRays, 8, 512) || !bounded(bake.openness.rays, 4, 128)
      || ![bake.texel, bake.floorReach, bake.wallReach, bake.flame, bake.hearthFlame, bake.bounceSpacing, bake.openness.reach, relief.wrap, daylight.openings, daylight.ambient].every(positive)
      || !(bake.facing > 0.71 && bake.facing < 1) || !(relief.strength >= 0 && relief.strength <= 4) || !(sheen.strength >= 0 && sheen.strength <= 4) || !(sheen.spread >= 0 && sheen.spread <= 1)
      || !(relief.range[0] > 0 && relief.range[0] <= 1 && relief.range[1] >= 1 && relief.range[1] <= 4)) throw new Error('Invalid room shell map');
  }
  if (a && (!bounded(a.depthSide, 16, 128) || !bounded(a.samples, 2, 12) || !bounded(a.dustLayers, 0, 5)
    || !(a.anisotropy >= 0 && a.anisotropy <= 0.75) || !(a.torchFill >= 0 && a.torchFill <= 1)
    || ![a.sunStep, a.entranceFade, a.referenceDaylight].every(positive))) throw new Error('Invalid room atmosphere');
  for (const m of Object.values(config.microdetail ?? {})) {
    if (!Array.isArray(m.scale) || m.scale.length !== 2 || !m.scale.every(positive)
      || ![m.relief, m.variation, m.contrast].every(v => Number.isFinite(v) && v >= 0 && v <= 0.5)) {
      throw new Error('Invalid room microdetail');
    }
  }
  settings = ['base', 'nearby', 'landmark'].includes(mode)
    ? { ...config, mode,
      shellMap: search.get('interiorShadows') === '0' ? null : map,
      ageing: search.get('interiorAgeing') === '0' ? null : age,
      atmosphere: search.get('interiorAir') === '0' ? null : a,
      microdetail: search.get('interiorDetail') === '0' ? null : config.microdetail,
      torch: search.get('interiorTorch') === '1',
      transport: search.get('interiorTransport') === '0' ? null : t && { ...t, flame: config.flame,
        scatter: search.get('indoorOptics') === '0' ? 0 : t.scatter,
        meshShadows: t.meshShadows && search.get('interiorMeshShadows') !== '0' }, gpu: search.get('interiorFade') !== 'cpu' } : null;
}

export function interiorLighting() {
  return settings;
}
