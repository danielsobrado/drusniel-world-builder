const DEFAULTS = {
  speedBoost: { enabled: true, speedMultiplier: 3, doubleTapWindowMs: 300 },
  freeFly: { enabled: true, moveSpeed: 24, fastMultiplier: 4, lookSensitivity: 0.003 },
  frameBudget: { enabled: true, targetFps: 144, reserveMs: 0.5, minimumMs: 0.25, maximumMs: 1.2, maxUploadBytes: 2097152,
    preparedHighWatermark: 32, preparedLowWatermark: 16, agingIntervalMs: 250, starvationMs: 2000 },
  drawPreparation: { enabled: true, meshesPerFrame: 2, loadingMeshesPerFrame: 16, loadingMaxSeconds: 60,
    warmFamilies: [], warmLeases: 2, warmTimeoutMs: 30000 },
  environmentPasses: { enabled: true, deadlineHygiene: false, windIntervalMs: 13.8, windMaxDeferralMs: 14,
    fieldMaxDeferralMs: 100, preparationSliceMs: 1, initialPassMs: 0.25 },
  residents: { enabled: true, radiusMeters: 220, maxResidents: 24, maxPerSettlement: 8,
    wanderRadius: 18, refreshSeconds: 0.5 },
  // Procedural town residents (MadePeople).
  libraryPeople: { anatomy: [], realismRaces: [], dialogueEnabled: false, materialMode: 'procedural', stopSeconds: 12, meetingMeters: 1.5, jobs: {}, bodies: 12, simplerMeters: 13, pictureMeters: 45, cacheMiB: 0 },
  // The World Simulator's game export: named people as residents (world-simulator/docs/09).
  worldSim: { enabled: true, path: 'world-sim', nameplateMeters: 4 },
  serpents: { enabled: true, maxResident: 2, regionSize: 256, loadRadius: 180,
    unloadRadius: 260, spawnChance: 0.12, tileIds: [5, 7], sizeScale: 0.06, entries: [] },
  tour: { enabled: true, durationSeconds: 45, radiusMeters: 180, clearanceMeters: 18,
    lookAheadMeters: 12, preloadMeters: 40 },
  mobile: { enabled: true, maxShortSide: 900, requireCoarsePointer: true,
    pixelRatioCap: 1, initialQuality: 'low', lookSensitivity: 0.006 },
  recovery: { enabled: true },
  // PlayerEntryTransition: hold the player until the world around the spawn is ready.
  playerEntry: { enabled: true, settleFrames: 12, hitchFrameMs: 50, lookSweepSteps: 4,
    framesPerHeading: 3, stabilizeMaxMs: 8000, timeoutMs: 60000, maxWaitMs: 300000 },
  treeRoots: { enabled: true, rootHeight: 0.25, conformHeight: 3, maxSlope: 1.2,
    maxSink: 2, bury: 0.05, maxOverhang: 1 },
};

/** @param {string} [search] `?peopleCache=0` keeps no bodies of people between visits */
export function resolveExplorationConfig(source = {}, search = '') {
  const result = {};
  for (const [section, defaults] of Object.entries(DEFAULTS)) {
    const incoming = source[section] ?? {};
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      throw new Error(`exploration.${section} must be an object.`);
    }
    const block = { ...defaults, ...incoming };
    for (const [key, fallback] of Object.entries(defaults)) {
      const value = block[key];
      if (typeof fallback === 'boolean' && typeof value !== 'boolean') {
        throw new Error(`exploration.${section}.${key} must be boolean.`);
      }
      if (typeof fallback === 'number' && (!Number.isFinite(value) || value < 0
        || (fallback > 0 && key !== 'spawnChance' && key !== 'preparedLowWatermark' && value === 0))) {
        throw new Error(`exploration.${section}.${key} must be a finite valid budget.`);
      }
    }
    result[section] = block;
  }
  for (const [section, key] of [['frameBudget', 'maxUploadBytes'], ['frameBudget', 'preparedHighWatermark'], ['frameBudget', 'preparedLowWatermark'],
    ['drawPreparation', 'meshesPerFrame'], ['drawPreparation', 'loadingMeshesPerFrame'], ['residents', 'maxResidents'],
    ['residents', 'maxPerSettlement'], ['libraryPeople', 'bodies'], ['serpents', 'maxResident']]) {
    if (!Number.isSafeInteger(result[section][key])) throw new Error(`exploration.${section}.${key} must be an integer.`);
  }
  const warm = result.drawPreparation;
  if (!Array.isArray(warm.warmFamilies) || warm.warmFamilies.some(family => typeof family !== 'string' || !family)
    || !Number.isSafeInteger(warm.warmLeases)) {
    throw new Error('exploration.drawPreparation.warmFamilies must list family names and warmLeases must be an integer.');
  }
  if (new URLSearchParams(search).get('peopleCache') === '0') result.libraryPeople.cacheMiB = 0;
  const { simplerMeters, pictureMeters } = result.libraryPeople;
  if (pictureMeters < simplerMeters) {
    throw new Error('exploration.libraryPeople.pictureMeters must not be below simplerMeters.');
  }
  const { jobs, anatomy, materialMode, realismRaces, dialogueEnabled } = result.libraryPeople;
  if (!Array.isArray(realismRaces) || realismRaces.some(name => !['human', 'elf', 'darkElf', 'dwarf', 'goblin', 'orc'].includes(name)) || typeof dialogueEnabled !== 'boolean') {
    throw new Error('Invalid exploration.libraryPeople realism settings.');
  }
  if (!['procedural', 'hybrid', 'reduced'].includes(materialMode)) {
    throw new Error('Invalid exploration.libraryPeople.materialMode.');
  }
  if (!Array.isArray(anatomy) || anatomy.some(name => typeof name !== 'string' || !name.trim())) {
    throw new Error('exploration.libraryPeople.anatomy must list race identifiers.');
  }
  if (!jobs || typeof jobs !== 'object' || Array.isArray(jobs) || Object.values(jobs).some(job => !['farm', 'wood', 'workshop', 'sell', 'guard', 'pray', 'tend'].includes(job))) {
    throw new Error('Invalid exploration.libraryPeople.jobs mapping.');
  }
  const snakes = result.serpents;
  if (result.speedBoost.speedMultiplier <= 1 || result.speedBoost.speedMultiplier > 5
    || result.speedBoost.doubleTapWindowMs > 1000) {
    throw new Error('exploration.speedBoost requires a multiplier within (1, 5] and a tap window at most 1000 ms.');
  }
  if (result.frameBudget.maximumMs < result.frameBudget.minimumMs) {
    throw new Error('exploration.frameBudget.maximumMs must cover minimumMs.');
  }
  if (result.frameBudget.preparedLowWatermark >= result.frameBudget.preparedHighWatermark) {
    throw new Error('exploration.frameBudget.preparedLowWatermark must be below preparedHighWatermark.');
  }
  if (snakes.unloadRadius < snakes.loadRadius || snakes.spawnChance > 1
    || !Array.isArray(snakes.entries) || !Array.isArray(snakes.tileIds)
    || snakes.tileIds.some(id => !Number.isInteger(id) || id < 0 || id > 254)) {
    throw new Error('Invalid exploration.serpents residency or biome configuration.');
  }
  return result;
}
