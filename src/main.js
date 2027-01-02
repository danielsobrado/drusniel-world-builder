import { gpuTimingRequested } from './config/GpuTimingPolicy.js';
import './styles.css';
import './editor/roadside/roadside.css';
import { RoadsideDetailsView } from './editor/roadside/RoadsideDetailsView.js';
import { RoadsideDetailsUi } from './editor/roadside/RoadsideDetailsUi.js';
import { SettlementView } from './editor/world/settlements/view/SettlementView.js';
import { duskFromSky } from './editor/world/settlements/view/SettlementDusk.js';
import { createTownRuntime } from './editor/towns/TownRuntime.js';
import { kitTownsEnabled } from './editor/towns/townMode.js';
import { SettlementAmbience } from './editor/audio/settlement_ambience.js';
import { SettlementGroundBounce } from './editor/world/settlements/view/SettlementGroundBounce.js';
import { RendererCreationDiagnostics } from './render/RendererCreationDiagnostics.js';
import { installUvAttributeDiagnostics } from './render/UvAttributeDiagnostics.js';
import { canCreateWebGPUDevice } from './render/deviceLimits.js';
import './render/installViewportFramebufferSourcePatch.js';
import './editor/performance/frameRateDisplay.css';
import './editor/performance/qa/perfQa.css';
import './editor/player/playerMode.css';
import './editor/map/worldMap.css';
import './editor/ui/radialPalette.css';
import './editor/ui/compactMenus.css';
import './editor/inventory/inventory.css';
import { loadEditorConfig } from './config/loadEditorConfig.js';
import './editor/audio/index.js';
import { LoadingOverlay } from './editor/ui/LoadingOverlay.js';
import { LoadingTracker } from './editor/ui/LoadingTracker.js';
import { ESCAPE_PRIORITY, EscapeStack } from './editor/ui/EscapeStack.js';
import { assetFileName, bindAssetProgress, watchPlayerEntry } from './editor/ui/loadingSources.js';
import { PlayerEntryTransition } from './editor/player/PlayerEntryTransition.js';
import { chooseStartupLaunch, runStartupLaunch, startupWorldForUrl, trackLastSession } from './editor/startup/StartupLaunch.js';
import { readWorldReadiness } from './editor/world/WorldReadiness.js';
import { EditorCamera } from './editor/EditorCamera.js';
import { EditorUi } from './editor/EditorUi.js';
import { promptAzgaarImportOptions } from './editor/import/promptAzgaarImportOptions.js';
import { NaturalEditorUi } from './editor/ui/NaturalEditorUi.js';
import { EditorWorkspace } from './editor/ui/workspace/EditorWorkspace.js';
import { EnvironmentLookRenderer } from './editor/environment/EnvironmentLookNodes.js';
import { InfiniteTerrainView } from './editor/InfiniteTerrainView.js';
import { MacroFarTerrainView } from './editor/world/MacroFarTerrainView.js';
import { createLocationRuntime, loadsSurfaceBehind } from './editor/locations/createLocationRuntime.js';
import { savedSurfaceAnchor } from './editor/locations/LocationRuntime.js';
import { SurfaceBackgroundLoad } from './editor/locations/SurfaceBackgroundLoad.js';
import { CameraCutCoordinator } from './editor/world/CameraCutCoordinator.js';
import { WorldMapController } from './editor/map/WorldMapController.js';
import { WorldMapUi } from './editor/map/WorldMapUi.js';
import { GameplayOverlayController } from './editor/ui/GameplayOverlayController.js';
import { HeldLight } from './editor/inventory/HeldLight.js';
import { createMining } from './editor/mining/createMining.js';
import { InventoryController } from './editor/inventory/InventoryController.js';
import { InventoryStore } from './editor/inventory/InventoryStore.js';
import { InventoryUi } from './editor/inventory/InventoryUi.js';
import { ITEM_CATALOG, PLAYER_STARTING_LOADOUT } from './editor/inventory/itemCatalogRuntime.js';
import { ProceduralAssetManager } from './editor/workshop/ProceduralAssetManager.js';
import { ProceduralWorkshopUi } from './editor/workshop/ProceduralWorkshopUi.js';
import { ObjectMap } from './editor/ObjectMap.js';
import { ObjectView } from './editor/ObjectView.js';
import { OBJECT_CATALOG } from './editor/objectCatalog.js';
import { GodsEndAssetLibrary } from './editor/assets/godsEnd/GodsEndAssetLibrary.js';
import { FrameRateDisplay } from './editor/performance/FrameRateDisplay.js';
import { FrameRateMeter } from './editor/performance/FrameRateMeter.js';
import { FRAME_RATE_DISPLAY_INTERVAL_MS } from './editor/performance/frameRateConstants.js';
import { createLoadFrameGate } from './editor/performance/qa/LoadFrameGate.js';
import { assetStartupTelemetry } from './editor/performance/AssetStartupTelemetry.js';
import { PerfCounters } from './editor/performance/qa/PerfCounters.js';
import { HudPresentationBindings, hasCaptureBlockingOverlay } from './editor/player/hud/HudPresentationBindings.js';
import { HudVisibilityController } from './editor/player/hud/HudVisibilityController.js';
import { WorldVisualQa } from './editor/performance/qa/WorldVisualQa.js';
import { PerfQaHarness } from './editor/performance/qa/PerfQaHarness.js';
import { createObjectTownQaScene } from './editor/performance/qa/ObjectTownQaScene.js';
import { applyPerfQaDensityProfile } from './editor/performance/qa/PerfQaDensityProfiles.js';
import { parseQaParams } from './editor/performance/qa/parseQaParams.js';
import { PlayerController } from './editor/player/PlayerController.js';
import { ViewModeController } from './editor/player/ViewModeController.js';
import { ViewModeUi } from './editor/player/ViewModeUi.js';
import { createHudMinimapSource } from './editor/player/hud/createHudMinimapSource.js';
import { PLAYER_MODE_EDIT, PLAYER_MODE_WALK, PLAYER_MODE_FLY } from './editor/player/playerConstants.js';
import { isTreeImpostorBakeMode } from './editor/stylized/impostorBakeMode.js';
import { StylizedSurfaceView } from './editor/stylized/StylizedSurfaceView.js';
import { BiomeAssetPalette } from './editor/stylized/BiomeAssetPalette.js';
import { createWeatherController } from './editor/weather/weather_controller.js';
import { StormState, readStormOverride } from './editor/weather/storm/StormState.js';
import { createWeatherUi } from './editor/weather/weather_ui.js';
import {
  createWeatherTerrainSamplers,
  raycastTerrainHeightfield,
} from './editor/weather/weather_terrain_adapters.js';
import { attachSpellHotkeys, createSpellRuntime } from './editor/spells/spell_runtime.js';
import { PlayerVitals } from './editor/player/PlayerVitals.js';
import { createBogVents } from './editor/stylized/bog/BogVents.js';
import { GRASS_MARK } from './editor/stylized/meadow/MeadowInteractionMap.js';
import { attachCaptureHotkey } from './editor/input/attachCaptureHotkey.js';
import { ThirdPersonCamera } from './editor/player/ThirdPersonCamera.js';
import { createCharacterView } from './editor/character/createCharacterView.js';
import { audioBus, emitAudio } from './editor/audio/index.js';
import { WorldSoundscape } from './editor/audio/world_soundscape.js';
import { WorldMusic } from './editor/audio/world_music.js';
import { SurfaceWetness } from './editor/weather/surfaceWetness.js';
import { WetnessFieldPass } from './editor/weather/wetness/WetnessFieldPass.js';
import { SnowCover } from './editor/weather/storm/SnowCover.js';
import { SandCover } from './editor/weather/storm/SandCover.js';
import { createSnowFieldPass } from './editor/weather/storm/snowField/SnowFieldPass.js';
import { stormLevelUniform, stormRainUniform, stormSandCoverUniform, stormSnowCoverUniform, stormSnowFallUniform } from './editor/weather/storm/stormGroundUniforms.js';
import { SkyLookController } from './editor/stylized/sky/SkyLookController.js';
import { SKY_PRESETS } from './editor/stylized/sky/SkyPresets.js';
import { DayNightCycle, TIME_PRESET_ANCHORS } from './editor/stylized/sky/dayNightCycle.js';
import peopleConfig from '../config/people.yaml?compiled';
import sleepConfig from '../config/sleep.yaml?compiled';
import talkControls from '../config/talk.yaml?compiled';
import { TALK_CONFIG, TalkStore, startTalkEngine } from './labs/talk.js';
import combatConfig from '../config/combat.yaml?compiled';
import musicConfig from '../config/music.yaml?compiled';
import wildlifeConfig from '../config/wildlife.yaml?compiled';
import { BodyShop } from './editor/people/made/BodyShop.js';
import { Wardrobe } from './editor/people/Wardrobe.js';
import { Sleep } from './editor/sleep/Sleep.js';
import { SleepCurtain } from './editor/sleep/SleepCurtain.js';
import { ResidentMemory } from './editor/actors/ResidentMemory.js';
import { TownspersonTalk } from './editor/talk/TownspersonTalk.js';
import { TalkPanel } from './editor/talk/TalkPanel.js';
import { createSimulatorBackend } from './editor/sleep/createSimulatorBackend.js';
import { contentLibraryUrl } from './editor/ui/panels/contentLibrary.js';
import { WorldSimulatorClient } from './editor/sleep/WorldSimulatorClient.js';
import { SkyClock } from './editor/stylized/sky/SkyClock.js';
import { SnowCountryWeight } from './editor/stylized/sky/SnowCountryWeight.js';
import { SkyRegionSampler } from './editor/stylized/sky/SkyRegionSampler.js';
import { FallingLeaves } from './editor/stylized/leaves/FallingLeaves.js';
import { SnowPowderKicks } from './editor/stylized/powder/SnowPowderKicks.js';
import { WorldAmbience } from './editor/stylized/ambient/WorldAmbience.js';
import { HeroSelectUi } from './editor/character/HeroSelectUi.js';
import { updateCharacterOcclusion } from './editor/character/CharacterOcclusion.js';
import { setBodySeenFromInside } from './editor/character/firstPersonBody.js';
import { WorldWindPass } from './editor/weather/wind/WorldWindPass.js';
import { WaterfallMist } from './editor/stylized/mist/WaterfallMist.js';
import { WaterInteractionSurface } from './editor/stylized/WaterInteractionSurface.js';
import { RippleField } from './editor/water/RippleField.js';
import { BiomeSurfaceResponse } from './editor/biomes/BiomeSurfaceResponse.js';
import { createSpellSurfacePress } from './editor/spells/spellSurfacePress.js';
import { createRiverFallSiteSource } from './editor/water/RiverFallSites.js';
import { resolveWaterQualityFeatures } from './editor/water/WaterQuality.js';
import { configureSea, updateSeaState } from './editor/water/seaState.js';
import { closeFoliageState } from './editor/stylized/forest/closeFoliageSettings.js';
import { vegetationResponseState } from './editor/stylized/forest/vegetationResponse.js';
import { classifyFootstepGround, FOOTSTEP_GROUNDS } from './editor/audio/footstep_surface.js';
import { FootstepLoops } from './editor/audio/footstep_loops.js';
import { createGroundSnowSampler } from './editor/materials/GroundSnowSampler.js';
import {
  groundDeformationUniforms,
  readDeformationTexel,
  setDeformationBrushSink,
  setGroundDeformationRegion,
  stampDisc,
  stampFootprint,
  updateGroundDeformation,
} from './editor/stylized/deformation/groundDeformationState.js';
import { GpuSnowDeformSim } from './editor/stylized/deformation/GpuSnowDeformSim.js';
import { environmentalQaFlag } from './editor/performance/EnvironmentalQaFlags.js';
import { snowWakeRecorder } from './editor/stylized/deformation/SnowWakeRecorder.js';
import { PLAYER_WATER_DRY } from './editor/player/PlayerWaterState.js';
import { SwitchableCharacterView } from './editor/character/SwitchableCharacterView.js';
import {
  resolveHeroPreference,
  storeHeroPreference,
} from './editor/character/heroPreference.js';
import { PROCEDURAL_HERO_ID } from './config/validateCharacterConfig.js';

import { RendererStartupGuard } from './editor/lifecycle/RendererStartupGuard.js';
import { RendererRecovery } from './editor/lifecycle/RendererRecovery.js';
import { captureEditorRecoveryState, recoveryTerrainFocus, restoreEditorRecoveryState } from './editor/lifecycle/EditorRecoveryState.js';
import { ResourceScope } from './editor/lifecycle/ResourceScope.js';
import { DeferredWorkBudget } from './editor/performance/DeferredWorkBudget.js';
import { createFrameErrorReporter, runGuardedFrame } from './editor/performance/GuardedFrame.js';
import { StreamingPublicationScheduler, StreamingTaskResult } from './editor/performance/StreamingPublicationScheduler.js';
import { reserveEnvironmentalGroundTurn } from './editor/performance/EnvironmentalGroundTurn.js';
import { EnvironmentalPassScheduler } from './editor/performance/EnvironmentalPassScheduler.js';
import { EnvironmentalParticleBudget } from './editor/performance/EnvironmentalParticleBudget.js';
import { SpatialPerformanceOverlay } from './editor/performance/qa/SpatialPerformanceOverlay.js';
import { GpuPassProfiler } from './editor/performance/qa/GpuPassProfiler.js';
import { GpuPassFeedback, bindGpuFeedback } from './editor/performance/gpu/GpuPassFeedback.js';
import { AuxiliaryGpuFeedback } from './editor/performance/gpu/AuxiliaryGpuFeedback.js';
import { GpuComputeBudget, bindComputeBudget } from './editor/performance/gpu/GpuComputeBudget.js';
import { getUnderwaterBlend } from './editor/water/underwaterState.js';
import { StreamedDrawPreparation } from './render/preparation/StreamedDrawPreparation.js';
import { withSceneWarmup } from './render/preparation/SceneWarmup.js';
import { withPreparationFrame } from './render/preparation/DrawPreparation.js';
import { DeferredDrawWarmup } from './render/preparation/DeferredDrawWarmup.js';
import { collectRenderPipelines } from './render/preparation/AsyncRenderPipelines.js';
import { Combat } from './editor/combat/Combat.js';
import { SlainPeople } from './editor/combat/SlainPeople.js';
import { DIFFICULTY_EVENT, readDifficulty } from './editor/combat/DifficultyPreference.js';
import { ExplorationRuntime } from './editor/exploration/ExplorationRuntime.js';
/** How long the drow holds the casting stance after a spell fires. */
const SPELL_CAST_POSE_MS = 520;
import './editor/weather/weather.css';
import './editor/spells/spell_menu.css';
import { applySceneAssetSettings, isLoadableMap } from './editor/settings/SceneSettings.js';
import {
  loadBootSceneSettings,
  prefetchBootMap,
  resolveLocalGlb,
  SceneSettingsRuntime,
} from './editor/settings/SceneSettingsRuntime.js';
import { createPostProcessingSettings } from './render/postprocessing/PostProcessingSettings.js';
import { PostProcessingController } from './render/postprocessing/PostProcessingController.js';
import { PostProcessingFocusResolver } from './render/postprocessing/PostProcessingFocusResolver.js';
import {
  POST_PROCESSING_REACTIVE_EVENTS,
  POST_PROCESSING_RESET_REASONS,
} from './render/postprocessing/PostProcessingInvalidation.js';
import { TerrainAwareEditorController } from './editor/TerrainAwareEditorController.js';
import { ConstructionStore } from './editor/construction/ConstructionStore.js';
import { ConstructionMaterialStore } from './editor/construction/ConstructionMaterialStore.js';
import { ConstructionGizmoController } from './editor/construction/ui/ConstructionGizmoController.js';
import { ConstructionPaletteController } from './editor/construction/ui/ConstructionPaletteController.js';
import { ConstructionSpatialIndex } from './editor/construction/ConstructionSpatialIndex.js';
import { ConstructionCompilerClient } from './editor/construction/compile/ConstructionCompilerClient.js';
import { ConstructionView } from './editor/construction/render/ConstructionView.js';
import { ConstructionCompoundHlodView } from './editor/construction/render/ConstructionCompoundHlodView.js';
import { ConstructionGroundProvider } from './editor/construction/simulation/ConstructionGroundProvider.js';
import { RegionalHlodView } from './editor/stylized/hlod/RegionalHlodView.js';
import { HlodBudget } from './editor/stylized/hlod/HlodBudget.js';
import { RockClusterHlodView } from './editor/stylized/hlod/RockClusterHlodView.js';
import { CanopyStandHlodView } from './editor/stylized/hlod/CanopyStandHlodView.js';
import { TILE_BY_KEY, TILE_CATALOG } from './editor/tileCatalog.js';
import { GpuVoxelWorld } from './editor/voxel/GpuVoxelWorld.js';
import { VoxelPrototypeUi } from './editor/voxel/VoxelPrototypeUi.js';
import { VoxelStampStore } from './editor/voxel/VoxelStampStore.js';
import { createVoxelWorldLayout } from './editor/voxel/VoxelWorldLayout.js';
import { ChunkedHeightField } from './editor/world/ChunkedHeightField.js';
import { ChunkedTileMap } from './editor/world/ChunkedTileMap.js';
import { FloatingOrigin } from './editor/world/FloatingOrigin.js';
import { ProceduralWorldGenerator } from './editor/world/ProceduralWorldGenerator.js';
import { createSurfaceMaskConfig } from './editor/world/ChunkRenderPixels.js';
import { createVegetationScatterConfig } from './editor/stylized/vegetationScatter.js';
import { WorkerBackedWorldStore } from './editor/world/WorkerBackedWorldStore.js';
import { createDerivedCache } from './cache/createDerivedCache.js';
import { applyDerivedCacheSwitches } from './cache/derivedCacheSwitches.js';
import { createLabBuilder } from './labs/createLabBuilder.js';
import { WorldChunkWorkerClient } from './editor/world/WorldChunkWorkerClient.js';
import {
  IndexedDbWorldContentProvider,
  LocalFirstWorldContentProvider,
  UrlWorldContentProvider,
} from './editor/world/WorldContentProvider.js';
import {
  ConstructionCellProvider,
  HlodHorizonCuller,
  HlodProxyCoordinator,
  ObjectCellProvider,
  STREAMING_SOURCE_TYPE,
  SettlementCellProvider,
  TerrainCellProvider,
  VegetationCellProvider,
  WorldPartitionManager,
  backdropRevision,
} from './world-partition/index.js';

const TERRAIN_PREFETCH_REFRESH_MS = 200;

const BOOT_STEPS = Object.freeze([
  { id: 'settings', label: 'Scene settings' },
  { id: 'terrain', label: 'Terrain view and GPU device' },
  { id: 'assets', label: 'World assets' },
  { id: 'blades', label: 'Grass blade profiles' },
  { id: 'map', label: 'Initial map' },
  { id: 'prewarm', label: 'Compiling render pipelines' },
]);

async function startEditor(restoreState = null, launch = null) {
  if (window.location.search.includes('qaRecovery=1')) console.log('Recovery boot: start');
  const resources = new ResourceScope();
  const startup = resources.own(new RendererStartupGuard());
  try {
    const runtime = await initializeEditor(restoreState, resources, startup, launch);
    startup.dispose();
    return runtime;
  }
  catch (error) { resources.dispose(); throw error; }
}

async function initializeEditor(restoreState, resources, startup, launch = null) {
  let sceneReloadPending = false;
  const loading = new LoadingTracker();
  const loadingOverlay = new LoadingOverlay(document.body);
  resources.own(loadingOverlay);
  loadingOverlay.attach(loading);
  const boot = loading.begin({ title: 'Starting Drusniel World', steps: BOOT_STEPS });
  const closeBootTrace = assetStartupTelemetry.trace.bindLoadingSession(boot);
  resources.defer(closeBootTrace);
  resources.defer(() => assetStartupTelemetry.trace.dispose());
  boot.start('settings');
  let bootSceneSettings = null;
  let bootSceneSettingsError = null;
  try {
    bootSceneSettings = restoreState?.document.visualConfig?.sceneSettings
      ? { document: restoreState.document.visualConfig.sceneSettings, sourceUrl: window.location.href }
      : await loadBootSceneSettings();
  } catch (error) {
    bootSceneSettingsError = error;
  }
  const config = loadEditorConfig();
  if (restoreState?.backend) config.renderer.forceWebGL = restoreState.backend === 'webgl';
  if (!config.renderer.forceWebGL
      && !await canCreateWebGPUDevice({ powerPreference: config.renderer.powerPreference ?? 'high-performance' })) {
    console.warn('No WebGPU device; starting on the WebGL renderer profile.');
    config.renderer.forceWebGL = true;
  }
  const postProcessingStore = createPostProcessingSettings(
    config.stylizedSurface.postProcessing,
  );
  const perfQaConfig = parseQaParams(window.location.search);
  if (perfQaConfig) {
    applyPerfQaDensityProfile(config, perfQaConfig.densityProfile);
    if (perfQaConfig.contactOcclusion !== null) {
      config.stylizedSurface.sky.godRays.volumetric.contactOcclusion.enabled = perfQaConfig.contactOcclusion;
    }
    if (!perfQaConfig.wsc) config.stylizedSurface.worldSurfaceContextField = false;
    if (!perfQaConfig.seaPolish) {
      config.stylizedSurface.water.sea.surf.enabled = false;
      config.stylizedSurface.water.sea.detail.enabled = false;
    }
  }
  const localAssetObjectUrls = [];
  resources.defer(() => { localAssetObjectUrls.forEach((url) => URL.revokeObjectURL(url)); });
  if (bootSceneSettings) {
    try {
      await applySceneAssetSettings(config, bootSceneSettings.document, {
        baseUrl: bootSceneSettings.sourceUrl,
        resolveLocalAsset: async (assetId) => {
          const url = await resolveLocalGlb(assetId);
          localAssetObjectUrls.push(url);
          return url;
        },
      });
    } catch (error) {
      bootSceneSettings = null;
      bootSceneSettingsError = error;
    }
  }
  const impostorBakeMode = isTreeImpostorBakeMode();
  const defaultTile = TILE_BY_KEY.get(config.map.defaultTile);
  if (!defaultTile) {
    throw new Error(`Unknown default tile: ${config.map.defaultTile}.`);
  }

  const NEAR_FAR_PLANE = 5000;
  const farTerrainRadius = config.world.farTerrain?.enabled !== false
    ? (config.world.farTerrain?.radiusMeters ?? 0)
    : 0;
  const nearView = {
    farPlane: NEAR_FAR_PLANE,
    skyRadius: config.stylizedSurface?.sky?.radius ?? NEAR_FAR_PLANE,
    fogDensity: config.stylizedSurface?.sky?.fogDensity ?? 0,
  };
  const farView = farTerrainRadius > 0
    ? (() => {
      const skyRadius = farTerrainRadius + config.world.floatingOriginThreshold + 8000;
      const densityScale = config.stylizedSurface?.sky?.aerial?.farDensityScale ?? 1.5;
      return { farPlane: skyRadius + 4000, skyRadius, fogDensity: densityScale / farTerrainRadius };
    })()
    : null;

  const root = document.querySelector('#app');
  const generator = new ProceduralWorldGenerator({
    seed: config.world.seed,
    version: config.world.generatorVersion,
    heightScale: config.world.heightScale,
    seaLevel: config.world.seaLevel,
  });
  const surfaceMaskConfig = createSurfaceMaskConfig(config.stylizedSurface, {
    tileSize: config.map.tileSize,
  });
  const vegetationScatterConfig = createVegetationScatterConfig(
    config.stylizedSurface,
    config.map.tileSize,
  );
  const chunkWorker = new WorldChunkWorkerClient({
    chunkSize: config.world.chunkSize,
    generator,
    surfaceMaskConfig,
    vegetationScatterConfig,
    seaDiffractionConfig: config.stylizedSurface.water?.enabled !== false
      && config.stylizedSurface.water?.sea?.enabled !== false
      && config.stylizedSurface.water?.sea?.surf?.enabled
      && config.stylizedSurface.water.sea.surf.model === 'directionalBreakers'
      ? config.stylizedSurface.water.sea.surf.diffraction
      : null,
    workerCount: config.world.workerCount ?? null,
  });
  const localContent = new IndexedDbWorldContentProvider();
  const remoteContent = config.world.contentBaseUrl
    ? new UrlWorldContentProvider({ baseUrl: config.world.contentBaseUrl })
    : null;
  const contentProvider = new LocalFirstWorldContentProvider({
    local: localContent,
    remote: remoteContent,
  });
  const derivedCache = createDerivedCache(applyDerivedCacheSwitches(config.derivedCache, globalThis.location?.search));
  resources.own(derivedCache);
  if (typeof window !== 'undefined') {
    const derivedCacheHandle = Object.freeze({
      getStats: () => derivedCache.getStats(),
      clear: () => derivedCache.clear(),
      flushWrites: () => derivedCache.flushWrites(),
    });
    window.__derivedCache = derivedCacheHandle;
    resources.own({
      dispose() {
        if (window.__derivedCache === derivedCacheHandle) {
          delete window.__derivedCache;
        }
      },
    });
  }
  const worldStore = new WorkerBackedWorldStore({
    chunkWorker,
    chunkSize: config.world.chunkSize,
    tileSize: config.map.tileSize,
    cacheLimit: config.world.maxCpuChunks,
    generator,
    surfaceMaskConfig,
    contentProvider,
    derivedCache,
  });
  resources.own(worldStore);
  const tileMap = new ChunkedTileMap({ worldStore, defaultTileId: defaultTile.id });
  const heightField = new ChunkedHeightField({ worldStore });
  const objectMap = new ObjectMap({ tileMap, objectCatalog: OBJECT_CATALOG });
  let biomeAssetPalette;
  try {
    biomeAssetPalette = new BiomeAssetPalette({
      stylizedConfig: config.stylizedSurface,
      document: bootSceneSettings?.document.biomeAssets ?? null,
    });
  } catch (error) {
    bootSceneSettingsError = error;
    biomeAssetPalette = new BiomeAssetPalette({ stylizedConfig: config.stylizedSurface });
  }
  const floatingOrigin = new FloatingOrigin({
    threshold: config.world.floatingOriginThreshold,
    snapSize: config.world.chunkSize * config.map.tileSize,
  });
  // A session resumed inside a location starts at the way out of it, and loads on from there.
  const surfaceBehind = !restoreState && !perfQaConfig && loadsSurfaceBehind(window.location.search);
  const surfaceAnchor = !surfaceBehind ? null : savedSurfaceAnchor(window.localStorage, window.location.search);
  if (restoreState) { floatingOrigin.originX = restoreState.origin.x; floatingOrigin.originZ = restoreState.origin.z; }
  else if (surfaceAnchor) floatingOrigin.update(surfaceAnchor);

  const voxelWorldLayout = createVoxelWorldLayout(config.voxelPrototype, config.map);
  const voxelStampStore = new VoxelStampStore({
    cells: [0, voxelWorldLayout.totalCellsY, 0],
    maxStamps: config.voxelPrototype.maxStamps,
    unboundedXZ: true,
  });

  const ui = new EditorUi({
    root,
    config,
    tileCatalog: TILE_CATALOG,
    tileMap,
    heightField,
    objectCatalog: OBJECT_CATALOG,
    objectMap,
  });
  resources.own(ui);
  ui.biomeAssets.attach(biomeAssetPalette);
  const frameRateDisplay = new FrameRateDisplay({ root });
  resources.own(frameRateDisplay);
  const frameRateMeter = new FrameRateMeter();

  const terrainView = new InfiniteTerrainView({
    container: ui.viewport,
    tileMap,
    heightField,
    worldStore,
    floatingOrigin,
    streamingConfig: config.world,
    rendererConfig: config.renderer,
    stylizedConfig: config.stylizedSurface,
  });
  resources.own(terrainView);
  startup.attach(terrainView.renderer);
  const creationDiagnostics = new RendererCreationDiagnostics(terrainView.renderer, assetStartupTelemetry.trace);
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('vegetationLodQa') === '1') {
    const uvProbe = installUvAttributeDiagnostics(terrainView.renderer);
    window.__vegetationUvProbe = uvProbe;
    resources.defer(() => { uvProbe.dispose(); if (window.__vegetationUvProbe === uvProbe) delete window.__vegetationUvProbe; });
  }
  resources.own(creationDiagnostics);

  if (window.location.search.includes('qaRecovery=1')) console.log('Recovery boot: GPU init');
  boot.start('terrain');
  const prefetchedMap = !restoreState
    ? prefetchBootMap({
      boot: bootSceneSettings,
      config,
      resolveAzgaarOptions: promptAzgaarImportOptions,
    })
    : null;
  const deferInitialTerrain = Boolean(restoreState || surfaceAnchor || bootSceneSettings?.pendingWorldKey
    || isLoadableMap(bootSceneSettings?.document.map));
  try {
    await startup.wait(terrainView.initialize({
      deferInitialTerrain,
      progressiveStartupTerrain: Boolean(config.exploration.drawPreparation?.enabled),
    }));
  } catch (error) {
    boot.fail(error);
    terrainView.dispose();
    worldStore.dispose();
    throw error;
  }
  const bootTrace = assetStartupTelemetry.trace;
  const postProcessingController = bootTrace.measureSync('boot.postProcessing', () => new PostProcessingController({
    renderer: terrainView.renderer,
    scene: terrainView.scene,
    postProcessingStore,
    sunDirection: terrainView.godRays.sunDirection,
    sunColor: config.stylizedSurface.sky.sunColor,
    atmosphericBudget: terrainView.stylizedConfig?.enhancements?.atmosphericPassAdmission ? terrainView.stylizedConfig.enhancements.atmosphericPassBudget : null,
    bypassProvider: () => (
      terrainView.godRays.enabled
      && terrainView.godRays.technique === 'volumetric'
    ),
  }));
  resources.own(postProcessingController);
  terrainView.setPostProcessingController(postProcessingController);
  const temporalUnsubscribers = [];
  resources.defer(() => { for (const unsubscribe of temporalUnsubscribers) unsubscribe(); });
  temporalUnsubscribers.push(
    floatingOrigin.subscribe(() => {
      postProcessingController.invalidate(
        POST_PROCESSING_RESET_REASONS.FLOATING_ORIGIN_REBASE,
      );
    }),
    worldStore.subscribe((change) => {
      if (change.kind === 'reset') {
        postProcessingController.invalidate(POST_PROCESSING_RESET_REASONS.WORLD_LOADED);
      } else if (change.kind === 'tile' || change.kind === 'height') {
        postProcessingController.notifyReactive(
          POST_PROCESSING_REACTIVE_EVENTS.TERRAIN_EDIT,
        );
      }
    }),
    voxelStampStore.subscribe(() => {
      postProcessingController.notifyReactive(
        POST_PROCESSING_REACTIVE_EVENTS.VOXEL_EDIT,
      );
    }),
    terrainView.subscribeStreaming((event) => {
      if (event.kind === 'mass-chunk-reassignment') {
        postProcessingController.invalidate(
          POST_PROCESSING_RESET_REASONS.MASS_CHUNK_REASSIGNMENT,
        );
      } else if (event.kind === 'chunk-streamed-in') {
        postProcessingController.notifyReactive(
          POST_PROCESSING_REACTIVE_EVENTS.CHUNK_STREAMED_IN,
        );
      }
    }),
  );

  const objectView = new ObjectView({
    terrainView,
    tileMap,
    heightField,
    objectMap,
    objectCatalog: OBJECT_CATALOG,
  });
  resources.own(objectView);
  const constructionStore = new ConstructionStore();
  const constructionSpatialIndex = new ConstructionSpatialIndex({
    chunkWorldSize: config.world.chunkSize * config.map.tileSize,
  });
  constructionStore.subscribe((change) => {
    if (change.kind === 'add' || change.kind === 'restore') {
      postProcessingController.notifyReactive(
        POST_PROCESSING_REACTIVE_EVENTS.CONSTRUCTION_PLACEMENT,
      );
    } else if (change.kind === 'remove' || change.kind === 'clear') {
      postProcessingController.notifyReactive(
        POST_PROCESSING_REACTIVE_EVENTS.CONSTRUCTION_REMOVAL,
      );
    } else if (change.kind === 'update' || change.kind === 'history') {
      postProcessingController.notifyReactive(
        change.after
          ? POST_PROCESSING_REACTIVE_EVENTS.CONSTRUCTION_PLACEMENT
          : POST_PROCESSING_REACTIVE_EVENTS.CONSTRUCTION_REMOVAL,
      );
    }
    if (change.kind === 'clear' || change.kind === 'replace') {
      constructionSpatialIndex.clear();
      for (const record of constructionStore.list()) constructionSpatialIndex.update(record);
      return;
    }
    if (change.hint?.decorationOnly) return;
    if (change.after) constructionSpatialIndex.update(change.after);
    else if (change.id) constructionSpatialIndex.remove(change.id);
  });
  const hlodConfig = config.worldPartition?.hlod ?? null;
  const hlodBudget = new HlodBudget(hlodConfig?.options);
  const hlodCoordinator = new HlodProxyCoordinator();
  const hlodHorizonCuller = new HlodHorizonCuller({
    enabled: Boolean(hlodConfig?.enabled !== false && hlodConfig?.horizonOcclusion?.enabled !== false),
    demandDriven: hlodConfig?.options?.demandHorizon,
    backdrop: hlodConfig?.options?.backdropWorker ? () => terrainView.macroFarTerrain : null,
    minDistanceMeters: hlodConfig?.horizonOcclusion?.minDistanceMeters ?? 512,
    maxSubdivisions: hlodConfig?.horizonOcclusion?.maxSubdivisions ?? 4,
    sampleHeight: (x, z) => terrainView.getCanonicalHeight(x, z),
    getRevision: hlodConfig?.options?.backdropWorker
      ? () => backdropRevision(terrainView.macroFarTerrain, worldStore.baseTerrainRevision)
      : () => `${worldStore.baseTerrainRevision}:${worldStore.revision}`,
  });
  resources.own(hlodHorizonCuller);

  const constructionCompiler = new ConstructionCompilerClient({ generator: config.labs.walls });
  resources.own(constructionCompiler);
  const constructionMaterialStore = new ConstructionMaterialStore();
  const constructionView = new ConstructionView({
    terrainView,
    store: constructionStore,
    compilerClient: constructionCompiler,
    materialStore: constructionMaterialStore,
    wallGenerator: config.labs.walls,
  });
  resources.own(constructionView);
  const constructionCompoundHlodView = new ConstructionCompoundHlodView({
    terrainView,
    store: constructionStore,
    constructionView,
    derivedCache,
    hlodConfig,
    hlodCoordinator,
    horizonCuller: hlodHorizonCuller,
  });
  constructionView.compoundHlodView = constructionCompoundHlodView;
  resources.own(constructionCompoundHlodView);
  const proceduralAssetManager = new ProceduralAssetManager({
    tileSize: tileMap.tileSize,
    objectMap,
    objectView,
    ui,
    lodConfig: config.objects?.lod,
  });
  resources.defer(() => proceduralAssetManager.clearInstalled());
  // The snow the terrain draws at a point, for what stands on it. Footsteps and
  // towns read it level; trees take the slope too, which sheds snow.
  const groundSnowOptions = {
    bake: config.stylizedSurface.materialBake,
    tileSize: config.map.tileSize,
    getTile: (x, z) => worldStore.getTile(x, z),
    getBiome: (x, z) => worldStore.generator?.sampleBiome?.(x, z),
    getSettled: (x, z) => worldStore.generator?.settledShare?.(x, z) ?? 0,
    getSeed: () => worldStore.generator?.toMetadata?.().seed,
    roadTileId: config.stylizedSurface.path?.tileId ?? 13,
  };
  const levelGroundSnowAt = createGroundSnowSampler(groundSnowOptions);
  const stylizedSurface = bootTrace.measureSync('boot.stylizedSurface', () => new StylizedSurfaceView({
    terrainView,
    objectMap,
    config: terrainView.stylizedConfig,
    baseUrl: import.meta.env.BASE_URL,
    biomeAssetPalette,
    // The snow band lives in the world's own configuration, so it is handed down
    // here rather than guessed at in the surface config: bark and ground have to
    // whiten at the same altitude, and this is the only place that can see both.
    snowBand: config.world?.farTerrain,
    bridgeSnowAt: createGroundSnowSampler({ ...groundSnowOptions, drifts: false }),
    groundSnowAt: createGroundSnowSampler({
      ...groundSnowOptions,
      getHeight: (x, z) => terrainView.getCanonicalHeight(x, z),
    }),
  }));
  resources.own(stylizedSurface);
  boot.start('assets');
  const releaseAssetProgress = bindAssetProgress(boot);
  ui.godRays.attachPostProcessing(postProcessingStore);
  ui.godRays.attachEffect(terrainView.godRays);
  ui.grass.attachTuning(stylizedSurface.grassTuning);
  ui.sceneLoading.attachTracker(loading);
  ui.grass.attachBladeProfiles(stylizedSurface.bladeProfiles);
  stylizedSurface.bladeProfiles.ready.then(() => ui.grass.renderBladeProfiles());
  boot.start('blades');
  await startup.wait(stylizedSurface.bladeProfiles.ready);

  if (impostorBakeMode) {
    await startup.wait(stylizedSurface.bakeRequest);
    return;
  }

  const SKY_PRESET_STORAGE_KEY = 'drusniel_sky_preset';
  const storedSkyPreset = (() => {
    try {
      return window.localStorage.getItem(SKY_PRESET_STORAGE_KEY);
    } catch {
      return null;
    }
  })();
  const macroFarTerrain = new MacroFarTerrainView({
    sunDirection: stylizedSurface.skyView?.sunDirection,
    horizonSky: stylizedSurface.skyView?.sunHazeFog?.horizonInputs(stylizedSurface.skyView.config.sky),
    scene: terrainView.scene,
    worldStore,
    floatingOrigin,
    config,
    forestFieldProvider: () => stylizedSurface.treeView?.manifestStore?.forestField ?? null,
  });
  resources.own(macroFarTerrain);
  terrainView.macroFarTerrain = macroFarTerrain;

  const editorCamera = new EditorCamera({
    canvas: terrainView.renderer.domElement,
    viewSize: config.camera.viewSize,
    minZoom: config.camera.minZoom,
    maxZoom: config.camera.maxZoom,
    damping: config.camera.damping,
    farPlane: nearView.farPlane,
  });
  resources.own(editorCamera);

  let playerController;
  let viewModeController;
  let controller;
  const gameplayOverlayController = new GameplayOverlayController({
    getPlayerController: () => playerController,
  });
  resources.own(gameplayOverlayController);
  let spellKeyHandler = null;
  const detachSpellHotkeys = attachSpellHotkeys(() => spellKeyHandler);
  resources.defer(() => { detachSpellHotkeys(); });
  resources.defer(() => { spellKeyHandler = null; });
  const inventoryStore = new InventoryStore(ITEM_CATALOG, null, {
    capacity: PLAYER_STARTING_LOADOUT.capacity,
  });
  inventoryStore.applyStartingLoadout(PLAYER_STARTING_LOADOUT);
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('inventoryDemo') === '1') {
    // Starting loadout already applied; demo flag keeps the same seeded bag for screenshots.
  }
  const inventoryController = new InventoryController({
    store: inventoryStore,
    overlayController: gameplayOverlayController,
    catalog: ITEM_CATALOG,
  });
  resources.own(inventoryController);
  const inventoryUi = new InventoryUi({ root, controller: inventoryController });
  resources.own(inventoryUi);
  const worldMapController = new WorldMapController({
    worldStore,
    floatingOrigin,
    tileSize: config.map.tileSize,
    getViewModeController: () => viewModeController,
    getPlayerController: () => playerController,
    getCameraCutCoordinator: () => cameraCutCoordinator,
    getCampaign: () => controller?.campaign ?? null,
    overlayController: gameplayOverlayController,
  });
  resources.own(worldMapController);
  const worldMapUi = new WorldMapUi({ root, controller: worldMapController });
  resources.own(worldMapUi);

  let cameraViewKeyHandler = null;
  const detachCameraViewHotkey = attachCaptureHotkey(() => cameraViewKeyHandler);
  resources.defer(() => { detachCameraViewHotkey(); });
// Ways into and out of places below ground (E) and their dev menu; registered before the player controller swallows keys.
let locationKeyHandler = null;
const detachLocationHotkey = attachCaptureHotkey(() => locationKeyHandler);
resources.defer(() => { locationKeyHandler = null; detachLocationHotkey(); });
// Doors in kit towns (E); registered before the player controller swallows keys.
let townKeyHandler = null;
const detachTownHotkey = attachCaptureHotkey(() => townKeyHandler);
resources.defer(() => { townKeyHandler = null; detachTownHotkey(); });
// Walk-mode HUD shortcuts (N, H, -, =); registered before the player controller swallows keys.
let hudKeyHandler = null;
const detachHudHotkey = attachCaptureHotkey(() => hudKeyHandler);
resources.defer(() => { hudKeyHandler = null; detachHudHotkey(); });
// `?towns=kit` draws burgs with the medieval kit instead of SettlementView (towns/townMode.js).
const kitTowns = kitTownsEnabled();

  playerController = new PlayerController({
    canvas: terrainView.renderer.domElement,
    terrainView,
    config: config.player,
    speedBoost: config.exploration.speedBoost,
    farPlane: nearView.farPlane,
  });
  resources.own(playerController);
  const characterGround = {
    heightAt: (x, z) => playerController.getGroundHeight(x, z),
  };
  const characterEnabled = config.character?.enabled !== false;
  const thirdPersonCamera = characterEnabled
    ? new ThirdPersonCamera({
      terrain: characterGround,
      fovDegrees: config.player.fovDegrees,
      farPlane: nearView.farPlane,
      config: config.character?.thirdPerson,
    })
    : null;
  viewModeController = new ViewModeController({
    editorCamera,
    playerController,
    terrainView,
    thirdPersonCamera,
    objectView,
    freeFlySettings: config.exploration.freeFly,
  });
  resources.own(viewModeController);
  const shiftWorldForOrigin = (rebase) => {
    viewModeController.shiftWorld(rebase.shiftX, rebase.shiftZ);
    controller.refreshObjects();
    constructionView.rebase();
    constructionCompoundHlodView.rebase();
    characterView?.shiftWorld(rebase.shiftX, rebase.shiftZ);
    snowPowder.shiftWorld(rebase.shiftX, rebase.shiftZ);
    worldAmbience.shiftWorld(rebase.shiftX, rebase.shiftZ);
    stylizedSurface.shiftOrigin(rebase.shiftX, rebase.shiftZ);
    exploration.shiftWorld(rebase.shiftX, rebase.shiftZ);
    townRuntime?.rebase();
  };
  const cameraCutCoordinator = new CameraCutCoordinator({ terrainView, playerController,
    viewModeController, shiftWorld: shiftWorldForOrigin,
    refreshObjects: () => objectView.syncResidency(true),
    notifyCut: () => {
      terrainView.settlementView?.resurvey();
      if (viewModeController.mode === PLAYER_MODE_WALK) playerEntry.begin('teleport');
      stylizedSurface.reflections?.invalidate();
      stylizedSurface.meadowGrass?.clearTransientInteraction();
      postProcessingController.invalidate(POST_PROCESSING_RESET_REASONS.CAMERA_TELEPORT);
    },
  });
  resources.own(cameraCutCoordinator);
  cameraViewKeyHandler = (event) => viewModeController.handleCameraViewKey(event);
  let previousViewMode = viewModeController.mode;
  let previousActiveCamera = viewModeController.camera;
  temporalUnsubscribers.push(
    viewModeController.subscribe((state) => {
      const activeCamera = viewModeController.camera;
      if (state.mode !== previousViewMode) {
        postProcessingController.invalidate(
          state.mode === PLAYER_MODE_WALK
            ? POST_PROCESSING_RESET_REASONS.PLAYER_SPAWNED
            : POST_PROCESSING_RESET_REASONS.CAMERA_MODE_CHANGED,
        );
        previousViewMode = state.mode;
      } else if (activeCamera !== previousActiveCamera) {
        postProcessingController.invalidate(
          POST_PROCESSING_RESET_REASONS.ACTIVE_CAMERA_REPLACED,
        );
      }
      previousActiveCamera = activeCamera;
    }),
    playerController.subscribeTeleports((pose, previous) => {
      if (!cameraCutCoordinator.active && (pose.x !== previous.x || pose.z !== previous.z)) {
        const canonical = terrainView.floatingOrigin.toCanonical(pose.x, pose.z);
        terrainView.cutToCanonical(canonical, performance.now());
        stylizedSurface.reflections?.invalidate();
      }
      postProcessingController.invalidate(
        POST_PROCESSING_RESET_REASONS.CAMERA_TELEPORT,
      );
    }),
  );

  const streamingFrameListeners = new Set();
  const streamingProbe = {
    getStatus: () => terrainView.getStreamingStatus(),
    onFrame: (listener) => {
      streamingFrameListeners.add(listener);
      return () => streamingFrameListeners.delete(listener);
    },
  };
  ui.sceneLoading.attachStreamingProbe(streamingProbe);
  const playerEntry = new PlayerEntryTransition({
    playerController, loading, onFrame: streamingProbe.onFrame,
    settings: config.exploration.playerEntry,
    worldName: () => sceneSettingsRuntime?.mapSource?.label ?? 'Drusniel World',
    readReadiness: () => readWorldReadiness({ terrainView, surface: stylizedSurface, playerController,
      camera: viewModeController.camera }),
    onCancel: () => viewModeController.setMode(PLAYER_MODE_EDIT),
  });
  resources.own(playerEntry);
  temporalUnsubscribers.push(watchPlayerEntry({ viewModeController, playerEntry, walkMode: PLAYER_MODE_WALK }));

  const bodies = new BodyShop({ settings: config.exploration.libraryPeople, wardrobe: new Wardrobe(peopleConfig), renderer: terrainView.renderer });
  resources.own(bodies);
  let simulated = {};
  const locations = createLocationRuntime({
    bodies, simulated: () => simulated,
    abandonWorldEntry: () => playerEntry.abandon(),
    surface: stylizedSurface, surfaceBudget: terrainView.stylizedConfig?.enhancements?.locationStructureBudget,
    renderer: terrainView.renderer, loading, playerController, viewModeController, cameraCutCoordinator,
    floatingOrigin, walkMode: PLAYER_MODE_WALK, baseUrl: import.meta.env.BASE_URL,
    readSettlementView: () => terrainView.settlementView,
    readSky: () => skyClock.read(),
    structureBudget: terrainView.stylizedConfig?.enhancements?.locationStructureStreaming
      ? terrainView.stylizedConfig.enhancements.locationStructureBudget : null,
    decorationBudget: terrainView.stylizedConfig?.enhancements?.locationDecorationAdmission
      ? terrainView.stylizedConfig.enhancements.locationDecorationBudget : null,
    atmosphericBudget: terrainView.stylizedConfig?.enhancements?.atmosphericPassAdmission ? terrainView.stylizedConfig.enhancements.atmosphericPassBudget : null,
  });
  resources.own(locations);
  let talk = null;
  locationKeyHandler = (event) => talk?.handleKey(event) || locations.handleKey(event);

  controller = new TerrainAwareEditorController({
    tileMap,
    heightField,
    worldStore,
    objectMap,
    terrainView,
    objectView,
    editorCamera,
    objectCatalog: OBJECT_CATALOG,
    brushSizes: config.brush.sizes,
    defaultBrushSize: config.brush.defaultSize,
    terrainConfig: config.terrain,
    voxelStampStore,
    proceduralAssetManager,
    constructionStore,
    constructionMaterialStore,
    constructionView,
    biomeAssetPalette,
    inventoryStore,
    worldInputBlockedProvider: () => gameplayOverlayController.isWorldInputBlocked()
      || viewModeController.mode === PLAYER_MODE_FLY || root.classList.contains('is-workshop-open'),
  });
  resources.own(controller);
  const godsEndAssets = new GodsEndAssetLibrary({
    renderer: terrainView.renderer, objectMap, objectView, controller,
    baseUrl: import.meta.env.BASE_URL,
  });
  resources.own(godsEndAssets);
  const environmentLookRenderer = new EnvironmentLookRenderer(terrainView);
  resources.own(environmentLookRenderer);
  controller.environmentLookRenderer = environmentLookRenderer;
  environmentLookRenderer.setDocument(controller.environmentLooks);
  const roadsideDetails = new RoadsideDetailsView({ terrainView, controller, assets: godsEndAssets, surface: stylizedSurface,
    constructionSpatialIndex,
    enabled: config.stylizedSurface.enhancements?.roadsideLanterns === true });
  resources.own(roadsideDetails);
  const rockClusterHlodView = new RockClusterHlodView({
    terrainView,
    stylizedSurface,
    stylizedConfig: config.stylizedSurface,
    derivedCache,
    hlodConfig,
    hlodCoordinator,
    horizonCuller: hlodHorizonCuller,
  });
  resources.own(rockClusterHlodView);
  const canopyStandHlodView = new CanopyStandHlodView({
    terrainView,
    stylizedConfig: config.stylizedSurface,
    stylizedSurface,
    derivedCache,
    hlodConfig,
    hlodCoordinator,
    horizonCuller: hlodHorizonCuller,
  });
  resources.own(canopyStandHlodView);
  // The threads that build the meshes of all labs (config/labs.yaml).
  const labBuilder = createLabBuilder(config.labs);
  resources.own(labBuilder);
  const settlementView = new SettlementView({ terrainView, baseUrl: import.meta.env.BASE_URL, labBuilder, bakedSurfaces: config.labs.bakedSurfaces, townHouses: config.labs.townHouses, townCastles: config.labs.townCastles, rockPacks: config.labs.rockPacks, townPlants: config.labs.townPlants,
    enabled: config.stylizedSurface.enhancements?.settlementBuildings !== false && !kitTowns,
    hlodConfig,
    hlodCoordinator,
    horizonCuller: hlodHorizonCuller,
    // Towns in snow country wear snow on every face turned up (SettlementSnow).
    snowGroundByTile: config.stylizedSurface.biomeLooks?.snow?.ground ?? [],
    buildingCharacterByTile: config.stylizedSurface.biomeLooks?.character?.building ?? null,
    duskProvider: () => duskFromSky(stylizedSurface?.skyView),
    // The key light, sun or moon, that falls through the rooms' windows (SettlementWindowLight).
    sunlightProvider: () => {
      const sky = stylizedSurface?.skyView;
      return sky ? { direction: sky.sunDirectionValue, color: sky.directional.color, intensity: sky.directional.intensity,
        hemisphere: sky.hemisphere, nightness: sky.look.nightness, look: sky.look } : null;
    } });
  resources.own(settlementView);
  terrainView.settlementView = settlementView;
  const regionalHlod = hlodConfig?.enabled && hlodConfig.options?.regional
    ? new RegionalHlodView({ terrain: terrainView, backdrop: macroFarTerrain, towns: settlementView,
      rocks: rockClusterHlodView, canopy: canopyStandHlodView, config: hlodConfig, cache: derivedCache })
    : null;
  if (regionalHlod) resources.own(regionalHlod);
  terrainView.exteriorProxyRoots = [macroFarTerrain.mesh, constructionCompoundHlodView.root,
    rockClusterHlodView.root, canopyStandHlodView.root, regionalHlod?.root].filter(Boolean);
  const settlementAmbience = new SettlementAmbience(audioBus);
// Inside a town, the sky light's ground bounce is its setts and earth, not meadow green,
// and sun shadows deepen for architectural contrast without darkening forest canopy floors.
const settlementGroundBounce = new SettlementGroundBounce(
  () => stylizedSurface?.skyView?.hemisphere ?? null,
  () => stylizedSurface?.skyView?.directional ?? null,
);
  resources.own(settlementAmbience);
  if (stylizedSurface.reflections) stylizedSurface.reflections.revisionProvider = () => constructionSpatialIndex.revision;
  if (stylizedSurface.farShadowAdmission) stylizedSurface.shadowRevisionProvider = () => constructionSpatialIndex.revision;
  const roadsideDetailsUi = new RoadsideDetailsUi(roadsideDetails);
  resources.own(roadsideDetailsUi);
  const postProcessingFocus = new PostProcessingFocusResolver({
    terrainView,
    playerController,
    editorController: controller,
    objectView,
    constructionView,
  });
  postProcessingController.focusDistanceProvider = (mode, camera, previousFocus) => (
    postProcessingFocus.resolve(mode, camera, previousFocus)
  );
  controller.onDocumentLoaded = (reason) => {
    const resetReason = POST_PROCESSING_RESET_REASONS[reason]
      ?? POST_PROCESSING_RESET_REASONS.WORLD_LOADED;
    postProcessingController.invalidate(resetReason);
  };
  controller.focusProvider = () => {
    const renderFocus = viewModeController.getFocusWorld();
    return floatingOrigin.toCanonical(renderFocus.x, renderFocus.z);
  };
  controller.cameraProvider = () => viewModeController.camera;
  controller.playerEditingProvider = () => viewModeController.paused;
  controller.editPreviewsAllowedProvider = () => (
    viewModeController.mode === PLAYER_MODE_EDIT && !viewModeController.awaitingSpawn
  );
  viewModeController.onPausedEditing = () => controller.selectTool('construction');
  viewModeController.onLeaveOrbitEditing = () => controller.clearHoverPreviews();
  viewModeController.onBeforeFreeFly = () => {
    controller.finishStroke();
    controller.cancelBlockedWorldInteraction();
  };
  playerController.constructionGround = new ConstructionGroundProvider({
    store: constructionStore,
    spatialIndex: constructionSpatialIndex,
    terrainView,
  });
  controller.constructionPalette = new ConstructionPaletteController({
    host: ui.viewport,
    controller,
    materialStore: constructionMaterialStore,
    onStatus: (message) => controller.emitNotice(message),
  });
  controller.constructionGizmo = new ConstructionGizmoController({
    host: ui.viewport,
    controller,
    palette: controller.constructionPalette,
    onStatus: (message) => controller.emitNotice(message),
  });

  const escapeStack = new EscapeStack();
  escapeStack.register(ESCAPE_PRIORITY.palette, () => {
    if (!controller.constructionGizmo?.isGridOpen) return false;
    controller.constructionGizmo.closeGrid();
    return true;
  }, { label: 'openings grid' });
  escapeStack.register(ESCAPE_PRIORITY.palette, () => {
    if (!controller.constructionPalette?.isOpen) return false;
    controller.constructionPalette.close();
    return true;
  }, { label: 'construction palette' });
  escapeStack.register(ESCAPE_PRIORITY.palette, () => {
    if (!controller.constructionGizmo?.isOpen) return false;
    controller.constructionGizmo.close();
    return true;
  }, { label: 'construction gizmo' });
  escapeStack.register(ESCAPE_PRIORITY.inspector, () => {
    if (!controller.constructionPalette?.isInspectorOpen) return false;
    controller.constructionPalette.closeInspector();
    return true;
  }, { label: 'construction inspector' });
  escapeStack.register(ESCAPE_PRIORITY.activeDrag, () => {
    if (!controller.constructionDrawing && !controller.constructionAnchorDrag
      && !controller.constructionGizmo?.directDrag) return false;
    controller.cancelConstructionGesture();
    controller.emitState();
    return true;
  }, { label: 'construction gesture' });
  escapeStack.register(ESCAPE_PRIORITY.selection, () => {
    if (!controller.selectedConstructionId && !controller.selectedObjectId) return false;
    controller.setSelectedConstruction(null);
    controller.setSelectedObject(null);
    controller.selectedAnchorId = null;
    controller.emitState();
    return true;
  }, { label: 'selection' });
  escapeStack.register(ESCAPE_PRIORITY.freeFlight, () => !viewModeController.cameraOverride && viewModeController.stopFreeFly(), { label: 'free flight' });
  escapeStack.register(ESCAPE_PRIORITY.playerPaused, () => {
    if (!viewModeController.paused) return false;
    viewModeController.setMode(PLAYER_MODE_EDIT);
    return true;
  }, { label: 'leave paused editing' });
  escapeStack.register(ESCAPE_PRIORITY.playerWalking, () => viewModeController.pause(), {
    label: 'pause into editing',
  });
  gameplayOverlayController.subscribe((state) => {
    if (state.activeOverlay != null) {
      controller.cancelBlockedWorldInteraction();
    }
  });

  const sceneSettingsRuntime = new SceneSettingsRuntime({
    controller,
    biomeAssetPalette,
    godRays: terrainView.godRays,
    postProcessingStore,
    config,
    boot: bootSceneSettings,
    prefetchedMap,
    resolveAzgaarOptions: promptAzgaarImportOptions,
    afterMapLoad: async (worldDocument) => {
      ui.syncImportedBiomeTiles(worldDocument);
      ui.minimap.recenter(controller.getFocusCell?.());
    },
  });
  sceneSettingsRuntime.onSceneReload = (document, url) => {
    sceneReloadPending = true;
    ui.sceneLoading.showReload(
      'Reloading for the world look',
      document?.name ?? (url ? assetFileName(url) : ''),
    );
  };
  controller.sceneSettingsProvider = () => sceneSettingsRuntime.capture();
  roadsideDetailsUi.attachRenderingSettings(sceneSettingsRuntime);
  controller.sceneSettingsConsumer = (document) => {
    sceneSettingsRuntime.applyVisualSettings(document);
    ui.godRays.syncSettings(terrainView.godRays.getSettings());
  };
  ui.bind(controller);
  ui.sceneSettings.attach(sceneSettingsRuntime).catch((error) => {
    ui.showToast(`Settings library unavailable: ${error.message}`, true);
  });
  if (bootSceneSettingsError) {
    ui.showToast(
      `Requested world look ignored: ${bootSceneSettingsError.message}`,
      true,
    );
  }
  if (window.location.search.includes('qaRecovery=1')) console.log('Recovery boot: document');
  boot.start('map');
  try {
    if (restoreState) await startup.wait(controller.loadDocument(restoreState.document, { loadReason: 'renderer-recovery' }));
    else await startup.wait(sceneSettingsRuntime.applyInitialRuntime());
  } catch (error) {
    startup.throwIfLost();
    sceneReloadPending = false;
    ui.sceneLoading.failReload(error);
    boot.fail(error);
    ui.showToast(`Preset map not loaded: ${error.message}`, true);
  }
  if (sceneReloadPending) {
    stylizedSurface.ready?.catch?.(() => {});
    stylizedSurface.bakeRequest?.catch?.(() => {});
    return;
  }
  if (deferInitialTerrain) {
    const focus = restoreState ? recoveryTerrainFocus(restoreState) : viewModeController.getFocusWorld();
    await startup.wait(terrainView.prepareInitialTerrain(floatingOrigin.toCanonical(focus.x, focus.z)));
  }
  ui.godRays.syncSettings(terrainView.godRays.getSettings());
  const proceduralWorkshop = new ProceduralWorkshopUi({
    root,
    manager: proceduralAssetManager,
    onBaked: (record) => {
      controller.selectObjectDefinition(record.key);
      ui.showToast(`${record.label} is ready to place from Objects.`);
    },
  });
  resources.own(proceduralWorkshop);
  ui.attachWorkshop(proceduralWorkshop);
  const naturalEditor = new NaturalEditorUi(ui);
  resources.own(naturalEditor);
  const editorWorkspace = new EditorWorkspace({
    editor: ui, natural: naturalEditor, fps: frameRateDisplay, viewMode: viewModeController,
    openMap: () => worldMapController.open(),
    explore: () => viewModeController.setMode(PLAYER_MODE_WALK, { requestPointerLock: true }),
    fixedNatural: Boolean(perfQaConfig),
  });
  resources.own(editorWorkspace);
  resources.defer(escapeStack.register(ESCAPE_PRIORITY.modal, (event) => editorWorkspace.escape(event), { label: 'editor workspace' }));
  ui.syncCommandButtons();
  const playerVitals = new PlayerVitals();
  const hudMinimapSource = createHudMinimapSource({
    minimap: ui.minimap,
    controller,
    tileMap,
    getBaseTerrain: () => worldMapController.getBaseTerrain(),
    getLocationLabel: () => {
      const site = locations.runtime.activeSite;
      return site ? { label: site.title, color: site.theme?.accent ?? '#ff9a4a' } : null;
    },
  });
  const viewModeUi = new ViewModeUi({
    root,
    controller: viewModeController,
    hud: {
      vitals: playerVitals,
      minimap: hudMinimapSource,
      getRenderer: () => terrainView.renderer,
      discovery: {
        tileSize: config.map.tileSize,
        getFocusCanonical: () => controller.focusProvider?.() ?? null,
        getActiveSite: () => locations.runtime.activeSite,
        getNearestSettlement: (pos) => (
          settlementView?.enabled ? settlementView.nearestTown(pos) : null
        ) ?? townRuntime?.streamer?.nearestTown?.(pos) ?? null,
        describeRegion: (cellX, cellZ) => hudMinimapSource.describeRegion(cellX, cellZ),
      },
    },
  });
  resources.own(viewModeUi);
  // A scripted walk must neither be bitten nor go round by the start.
  const slainPeople = new SlainPeople();
  const combat = perfQaConfig ? null : new Combat({
    config: combatConfig, slainPeople, vitals: playerVitals, level: readDifficulty(combatConfig.difficulty),
    onFoeHurt: ({ name, vigour, seenBy }) => viewModeUi.hud.showFoe({ name, left: vigour.left / vigour.most, seen: seenBy?.length ?? 0 }),
    onPlayerHurt: ({ harm }) => viewModeUi.hud.showHurt(harm / combatConfig.player.life),
  });
  if (combat) {
    const followDifficulty = ({ detail }) => combat.setLevel(detail);
    window.addEventListener(DIFFICULTY_EVENT, followDifficulty);
    resources.defer(() => window.removeEventListener(DIFFICULTY_EVENT, followDifficulty));
  }
  let sleep = null;
  let worldMusic = null;
  hudKeyHandler = (event) => {
    if (gameplayOverlayController.isWorldInputBlocked()) return false;
    if (event.code === sleepConfig.key && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && viewModeController.mode === PLAYER_MODE_WALK) {
      void sleep?.begin();
      return true;
    }
    return viewModeUi.hud.handleKeyDown(event);
  };

  let farViewActive = false;
  const applyViewDistance = (active) => {
    const view = active && farView ? farView : nearView;
    for (const camera of [editorCamera.camera, playerController.camera]) {
      camera.far = view.farPlane;
      camera.updateProjectionMatrix();
    }
    stylizedSurface.setViewDistance({ skyRadius: view.skyRadius, fogDensity: view.fogDensity });
  };
  applyViewDistance(false);

  const voxelPrototype = new GpuVoxelWorld({
    terrainView,
    layout: voxelWorldLayout,
    stampStore: voxelStampStore,
  });
  resources.own(voxelPrototype);
  const voxelPrototypeUi = new VoxelPrototypeUi({
    root,
    prototype: voxelPrototype,
    controller,
    stampStore: voxelStampStore,
  });
  resources.own(voxelPrototypeUi);
  const voxelStatus = await startup.wait(voxelPrototype.initialize({ x: 0, z: 0 }));
  voxelPrototypeUi.render();
  if (voxelStatus.code === 'failed') {
    console.error('GPU voxel world failed to initialize.', voxelStatus.error);
  }

  await startup.wait(stylizedSurface.ready);
  assetStartupTelemetry.markAssetsReady();
  await startup.wait(roadsideDetails.initialize());

  const weatherSettings = {
    weatherMode: config.weather?.mode ?? 'off',
    weatherIntensity: config.weather?.intensity ?? 0.7,
    weatherWindX: config.weather?.windX ?? -0.42,
    weatherWindZ: config.weather?.windZ ?? 0.18,
  };
  const weatherEnabled = config.weather?.enabled !== false;
  // One advected gust field for everything that sways, rendered once per frame
  // into a small camera-centred texture.
  const worldWind = new WorldWindPass({
    forestSlots: terrainView.slots,
    config: config.weather?.windField ?? {},
    defaultDirection: config.stylizedSurface?.wind?.direction ?? [1, 0],
  });
  resources.own(worldWind);
  let lastWindTimestamp = null;
  const oceanWeatherScratch = { enabled: false, directionDegrees: 0, intensity: 1 };
  const waterVisual = config.stylizedSurface.water;
  configureSea(waterVisual.enabled !== false && resolveWaterQualityFeatures(waterVisual).flow
    ? waterVisual.sea
    : null);
  // Every weather reader below takes this frame's eased storm channels.
  const calmStorm = StormState.emptyFrame();
  const stormFrame = () => weatherController?.storm ?? calmStorm;
  // How stormy the sea is: wind roughens it, the top of the storm fully.
  const seaStormForWeather = () => {
    const storm = stormFrame();
    // The sustained wind, not its squalls: a sea builds over hours, and a gusting
    // wind would keep the FFT spectrum re-transitioning every frame.
    const wind = storm.wind / (storm.squallFactor || 1);
    return Math.min(1, wind * (0.5 + 0.5 * Math.min(1, Math.max(0, (storm.storm - 0.5) * 2))));
  };
  const fallSites = createRiverFallSiteSource(() => worldStore.generator);
  const waterfallMist = new WaterfallMist({
    scene: terrainView.scene,
    floatingOrigin: terrainView.floatingOrigin,
    getSites: fallSites,
    getSkyView: () => stylizedSurface.skyView ?? null,
    config: waterVisual.waterfall,
    alphaCutoff: terrainView.stylizedConfig?.enhancements?.environmentalFragmentAdmission
      ? terrainView.stylizedConfig.enhancements.environmentalFragmentBudget.transparentAlphaCutoff : 0,
    enabled: waterVisual.enabled !== false && waterVisual.foam.enabled
      && resolveWaterQualityFeatures(waterVisual).foam,
  });
  resources.own(waterfallMist);
  // Rain on the ground and wind in the open, for the ambient beds; the sea
  // reads the same rain. Snow and lightning feed the storm beds and thunder.
  const weatherAudioLevelsScratch = { rain: 0, wind: 0.25, snow: 0, lightning: 0, sand: 0 };
  const weatherAudioLevels = () => {
    const storm = stormFrame();
    weatherAudioLevelsScratch.rain = Math.min(1, storm.rain);
    weatherAudioLevelsScratch.wind = Math.max(0.25, storm.wind);
    weatherAudioLevelsScratch.snow = Math.min(1, storm.snow);
    weatherAudioLevelsScratch.lightning = storm.lightning;
    weatherAudioLevelsScratch.sand = weatherSettings.weatherMode === 'sandstorm' ? Math.min(1, storm.wind) : 0;
    return weatherAudioLevelsScratch;
  };
  const surfaceWetness = new SurfaceWetness(config.stylizedSurface.wetness);
  const wetnessField = WetnessFieldPass.forTerrain(terrainView, stylizedSurface.skyView ?? null, config.stylizedSurface.wetness.field);
  if (wetnessField) resources.own(wetnessField);
  const snowCover = new SnowCover(config.stylizedSurface.snowCover);
  // Windblown sand a sandstorm leaves on desert ground (desert-sand-field plan).
  const sandCover = new SandCover(config.weatherEffects.sandField);
  // Where that snow and sand build first (storm-snow-field plan); null when both are off.
  const snowField = createSnowFieldPass({ config: config.weatherEffects.snowField, sand: config.weatherEffects.sandField,
    terrainView, sunDirection: stylizedSurface.skyView?.sunDirection ?? null });
  if (snowField) resources.own(snowField);
  // A snapped storm (?stormSnap=1) shows the ground it leaves at steady state.
  const groundSnap = readStormOverride(typeof window === 'undefined' ? '' : window.location.search)?.snap === true;
  // QA asks for the same steady state for a frame or two (each look shot starts from its own weather).
  let weatherSnapFrames = 0;
  const requestWeatherSnap = (frames = 2) => { weatherSnapFrames = Math.max(weatherSnapFrames, frames); };
  let lastWetnessSeconds = null;
  let lastBiomeSurfaceSeconds = null;
  // Time of day, greyed by the weather; the far haze follows the fog colour.
  const skyLooks = stylizedSurface.skyView
    ? new SkyLookController({
      skyView: stylizedSurface.skyView,
      preset: storedSkyPreset ?? undefined,
      onLook: (look) => macroFarTerrain.setFogColor(look.fogColor),
    })
    : null;
  // The animated clock, when a world turns it on: it only chooses a time preset,
  // which the sky eases in, so the sky stays the one lighting authority. Disabled
  // or paused it is a no-op, and the manual Time selector and capture tools that
  // set the lights directly keep their look.
  const skyCycleConfig = config.stylizedSurface?.sky?.cycle;
  const dayNightCycle = skyLooks && skyCycleConfig?.enabled
    ? new DayNightCycle({
      hour: skyCycleConfig.hour,
      dayLengthSeconds: skyCycleConfig.dayLengthSeconds,
      latitudeDegrees: skyCycleConfig.latitudeDegrees,
      paused: skyCycleConfig.paused,
    })
    : null;
  const skyClock = new SkyClock({ cycle: dayNightCycle, looks: skyLooks, skyView: stylizedSurface.skyView });
  let lastLocationSeconds = null;
  const fallingLeavesOrigin = { x: 0, z: 0 };
  const snowCountryOrigin = { x: 0, z: 0 };
  const soundscapeOrigin = { x: 0, z: 0 };
  const weatherOrigin = { x: 0, z: 0 };
  const fallingLeaves = new FallingLeaves({
    scene: terrainView.scene,
    config: config.stylizedSurface.fallingLeaves,
    foliageConfig: config.stylizedSurface,
    getTile: (cellX, cellZ) => worldStore.getTile(cellX, cellZ),
    getTileSize: () => config.map.tileSize,
    getOrigin: () => terrainView.floatingOrigin.readState(fallingLeavesOrigin),
    getForestField: () => stylizedSurface.treeView?.manifestStore?.forestField ?? null,
    getSettlementField: () => worldStore.generator?.ensureSettlementField?.() ?? null,
  });
  resources.own(fallingLeaves);
  const snowCountry = new SnowCountryWeight({
    getTile: (cellX, cellZ) => worldStore.getTile(cellX, cellZ),
    getTileSize: () => config.map.tileSize,
    getOrigin: () => terrainView.floatingOrigin.readState(snowCountryOrigin),
    getGroundHeight: (x, z) => terrainView.getCanonicalHeight(x, z),
    snowLine: config.stylizedSurface.materialBake.classification.snowLine,
    snowFade: config.stylizedSurface.materialBake.classification.snowFade,
    looks: config.stylizedSurface.biomeLooks,
  });
  // Each part of the map gets its own air: biomes kilometres out set the region's
  // sky, the ground close by only nudges it (stylized/sky/skyRegionClimate.js).
  const skyRegion = new SkyRegionSampler({
    getBiome: (cellX, cellZ) => {
      const generator = worldStore.generator;
      return generator?.sampleBiome?.(cellX, cellZ) ?? generator?.sampleTile?.(cellX, cellZ) ?? null;
    },
    getTileSize: () => config.map.tileSize,
    getOrigin: () => terrainView.floatingOrigin.getState(),
    getGroundHeight: (x, z) => terrainView.getCanonicalHeight(x, z),
    getSeaLevel: () => worldStore.generator?.seaLevel ?? 0,
    getSeed: () => worldStore.generator?.toMetadata?.().seed ?? 0,
    // Full inside a town's radius, gone 120 m beyond it.
    getTownPresence: (x, z) => {
      const town = settlementView?.enabled ? settlementView.nearestTown({ x, z }) : null;
      return town ? Math.max(0, Math.min(1, (town.radius + 120 - town.distance) / 120)) : 0;
    },
  });
  const worldAmbience = new WorldAmbience({
    settings: config.stylizedSurface.ambientEffects,
    terrainView,
    getGenerator: () => worldStore.generator,
    getTile: (cellX, cellZ) => worldStore.getTile(cellX, cellZ),
    tileSize: config.map.tileSize,
    skyView: stylizedSurface.skyView ?? null,
    defaultWindDirection: config.stylizedSurface?.wind?.direction ?? [1, 0],
    snowLine: config.stylizedSurface.materialBake.classification.snowLine,
  });
  resources.own(worldAmbience);
  const snowPowder = new SnowPowderKicks({
    scene: terrainView.scene,
    config: config.stylizedSurface.snowPowder,
    sunDirection: terrainView.godRays.sunDirection,
  });
  resources.own(snowPowder);
  const worldSoundscape = new WorldSoundscape({
    audioBus,
    getTile: (cellX, cellZ) => worldStore.getTile(cellX, cellZ),
    getTileSize: () => config.map.tileSize,
    getSeaLevel: () => worldStore.generator?.seaLevel ?? 0,
    getOrigin: () => terrainView.floatingOrigin.readState(soundscapeOrigin),
    getWeather: weatherAudioLevels,
    isNight: () => Boolean(skyLooks?.night),
    getWaterKind: (x, z) => worldStore.generator?.sampleWater?.(x / config.map.tileSize, -z / config.map.tileSize)?.kind ?? 0,
    getSnowCountry: () => snowCountry.value,
    isUnderwater: () => viewModeController.mode === PLAYER_MODE_WALK
      && playerController.isHeadSubmerged(),
    getFallSites: fallSites,
    getCollisionWorld: () => playerController.collisionRuntime?.world ?? null,
    getBiomeCalls: () => config.stylizedSurface.biomeLooks?.calls ?? null,
    baseUrl: import.meta.env.BASE_URL,
    getGust: () => {
      const { position } = viewModeController.camera;
      return worldWind.sample(position.x, position.z).gust;
    },
  });
  resources.own(worldSoundscape);
  const waterInteraction = resources.own(new WaterInteractionSurface({ terrainView,
    player: playerController, config: config.stylizedSurface.water,
    rippleField: new RippleField({ renderer: terrainView.renderer }) }));
  const gpuSnowDeform = new GpuSnowDeformSim({
    renderer: terrainView.renderer,
    pingPong: environmentalQaFlag(terrainView.renderer, 'snowDeformationPingPong'),
    tiledStencil: environmentalQaFlag(terrainView.renderer, 'snowDeformationTiledStencil'),
    binnedBrushes: environmentalQaFlag(terrainView.renderer, 'snowDeformationBinnedBrushes'),
    sparseBrushes: environmentalQaFlag(terrainView.renderer, 'snowDeformationSparseTiles'),
  });
  setDeformationBrushSink((brush) => gpuSnowDeform.brush(brush));
  resources.own({ dispose() { setDeformationBrushSink(null); gpuSnowDeform.dispose(); } });
  // How the region's water ripples and its ground takes prints (biome-looks `ripples`, `prints`).
  const biomeSurface = new BiomeSurfaceResponse({
    surface: config.stylizedSurface.biomeLooks.surface,
    getTile: (cellX, cellZ) => worldStore.getTile(cellX, cellZ),
    getTileSize: () => config.map.tileSize,
  });
  const biomeSurfaceOrigin = {};
  const pressSpellSurface = createSpellSurfacePress({
    water: waterInteraction,
    getOrigin: () => terrainView.floatingOrigin.readState(biomeSurfaceOrigin),
    stampDisc,
    now: () => performance.now() / 1000,
  });
  const weatherController = weatherEnabled
    ? createWeatherController({
      scene: terrainView.scene,
      camera: viewModeController.camera,
      isWebGpu: true,
      worldCells: 1e9,
      samplers: createWeatherTerrainSamplers(terrainView),
      effects: config.weatherEffects,
      getOrigin: () => terrainView.floatingOrigin.readState(weatherOrigin),
      getSettings: () => weatherSettings,
      getCamera: () => viewModeController.camera,
      getSunDirection: () => stylizedSurface.skyView?.sunDirectionValue ?? undefined,
      stormOverride: readStormOverride(typeof window === 'undefined' ? '' : window.location.search),
    })
    : null;
  resources.own(weatherController);
  // Thunder follows each strike from where its flash was.
  weatherController?.lightning?.subscribe?.((strike) => worldSoundscape.strike(strike));
  if (weatherController && weatherSettings.weatherMode !== 'off') {
    postProcessingController.notifyReactive(
      POST_PROCESSING_REACTIVE_EVENTS.WEATHER_STARTED,
    );
  }

  const heroStorage = (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();
  const createHeroView = (heroId) => createCharacterView({
    scene: terrainView.scene,
    terrain: characterGround,
    sunDirection: terrainView.godRays.sunDirection,
    config: {
      ...(config.character ?? {}),
      hero: heroId,
      runSpeed: config.player.walkSpeed * config.player.runMultiplier,
    },
    getWeatherSettings: () => ({
      enabled: weatherEnabled && weatherSettings.weatherMode !== 'off',
      intensity: weatherSettings.weatherIntensity,
      windX: weatherSettings.weatherWindX,
      windZ: weatherSettings.weatherWindZ,
    }),
    loader: stylizedSurface.sceneAssets?.loader ?? null,
    renderer: terrainView.renderer,
    baseUrl: import.meta.env.BASE_URL,
  });
  const characterView = characterEnabled
    ? new SwitchableCharacterView({
      createView: createHeroView,
      heroId: resolveHeroPreference(config.character, {
        search: window.location.search,
        storage: heroStorage,
      }),
    })
    : null;
  resources.own(characterView);
  const heldLight = new HeldLight(inventoryStore, terrainView.scene, settlementView.playableRooms?.atlas?.transport);
  resources.own(heldLight);
  const mining = perfQaConfig || !config.labs.mining ? null : createMining({
    surface: stylizedSurface, terrainView, store: inventoryStore, hud: viewModeUi.hud, audioBus, playerController, worldStore,
    isBlocked: () => gameplayOverlayController.isWorldInputBlocked(), raiseArms: (...pose) => characterView?.beginCastAlongCamera(...pose),
  });
  if (mining) resources.own(mining);
  // Footfalls sound once the hero's stride lands them; the variant alternates
  // by foot and cycles so a run of steps never repeats one sound exactly.
  let footstepCount = 0;
  // What a foot lands on, for its sound: the same snow the terrain draws, the
  // tile's biome, and the beach band above the sea.
  const footstepSurface = (footstep, canonicalX, canonicalZ) => {
    const tileSize = config.map.tileSize;
    const generator = worldStore.generator;
    const tileId = worldStore.getTile(Math.floor(canonicalX / tileSize), Math.floor(-canonicalZ / tileSize));
    const snow = levelGroundSnowAt(canonicalX, canonicalZ, footstep.y, tileId);
    return classifyFootstepGround({
      inWater: footstep.surface === 'water',
      tileId,
      heightAboveSea: footstep.y - (generator?.seaLevel ?? 0),
      snow,
      groundByTile: config.stylizedSurface.biomeLooks?.footsteps,
    });
  };
  // The walking body in canonical metres, for the deep-snow wake; null when the
  // wake is off or nobody is walking, which only ages the trail already laid.
  const snowWakeEnabled = config.stylizedSurface?.snowWake?.enabled === true;
  // Read every frame, so both objects are reused rather than rebuilt.
  const snowWakeFooting = { x: 0, z: 0, footY: 0, grounded: false, waterState: PLAYER_WATER_DRY };
  const snowWakeOrigin = { x: 0, z: 0 };
  const snowWakeBodyScratch = { x: 0, y: 0, z: 0, grounded: false, inWater: false };
  const snowWakeBody = () => {
    if (!snowWakeEnabled || viewModeController.mode !== PLAYER_MODE_WALK) return null;
    const footing = playerController.readFooting(snowWakeFooting);
    const origin = terrainView.floatingOrigin.readState(snowWakeOrigin);
    snowWakeBodyScratch.x = footing.x + origin.x;
    snowWakeBodyScratch.y = footing.footY;
    snowWakeBodyScratch.z = footing.z + origin.z;
    snowWakeBodyScratch.grounded = footing.grounded;
    snowWakeBodyScratch.inWater = footing.waterState !== PLAYER_WATER_DRY;
    return snowWakeBodyScratch;
  };
  const footstepLoops = new FootstepLoops({
    audioBus,
    walkSpeed: config.player.walkSpeed,
    runSpeed: config.player.walkSpeed * config.player.runMultiplier,
    baseUrl: import.meta.env.BASE_URL,
  });
  resources.defer(() => footstepLoops.dispose());
  const footstepFooting = { x: 0, z: 0, footY: 0, grounded: false, waterState: PLAYER_WATER_DRY };
  const footstepOrigin = { x: 0, z: 0 };
  const footstepBody = { x: 0, z: 0, grounded: false };
  const footstepLoopBody = () => {
    if (!characterView || viewModeController.mode !== PLAYER_MODE_WALK || viewModeController.paused) return null;
    const footing = playerController.readFooting(footstepFooting);
    const origin = terrainView.floatingOrigin.readState(footstepOrigin);
    footstepBody.x = footing.x + origin.x;
    footstepBody.z = footing.z + origin.z;
    footstepBody.grounded = footing.grounded;
    return footstepBody;
  };
  const detachFootsteps = characterView?.onFootstep((footstep) => {
    footstepCount += 1;
    const origin = terrainView.floatingOrigin.getState();
    const canonicalX = footstep.x + origin.x;
    const canonicalZ = footstep.z + origin.z;
    if (footstep.surface !== 'water') {
      stampFootprint(canonicalX, canonicalZ, footstep.facing ?? 0);
    }
    const ground = footstepSurface(footstep, canonicalX, canonicalZ);
    const surface = FOOTSTEP_GROUNDS[ground];
    if (surface === 'snow') snowPowder.kick(footstep);
    footstepLoops.setGround(ground);
    // The ground's walk/run loop carries the steps once it has loaded.
    if (footstepLoops.covers(ground)) return;
    emitAudio(`player.footstep.${surface}`, {
      variant: (footstepCount % 3) + (footstep.foot === 'left' ? 0 : 0.5),
    });
  }) ?? null;
  const heroSelectUi = characterView
    ? new HeroSelectUi({
      root,
      heroes: [
        ...Object.entries(config.character?.roster ?? {}).map(([id, entry]) => ({
          id,
          name: entry.name ?? id,
          title: entry.title,
        })),
        { id: PROCEDURAL_HERO_ID, name: 'Drow', title: 'Procedural, cloth-simulated' },
      ],
      heroId: characterView.heroId,
      onSelect: async (heroId) => {
        const swapped = await characterView.setHero(heroId);
        if (swapped) storeHeroPreference(heroId, heroStorage);
        return swapped;
      },
    })
    : null;
  resources.own(heroSelectUi);
  resources.defer(() => { detachFootsteps?.(); });
  characterView?.setVisible(false);
  const characterInFirstPerson = config.character?.visibleInFirstPerson !== false;
  const weatherUi = weatherEnabled
    ? createWeatherUi({
      root: ui.viewport,
      settings: weatherSettings,
      timePresets: skyLooks
        ? Object.entries(SKY_PRESETS).map(([value, preset]) => ({ value, label: preset.label }))
        : null,
      timePreset: skyLooks?.preset,
      onTimeChange: (preset) => {
        // With the clock running, a time-of-day preset moves the clock to its
        // hour; any other look (meadow, glade…) stops the clock on it.
        const anchor = TIME_PRESET_ANCHORS.find((entry) => entry.preset === preset);
        if (dayNightCycle && anchor) {
          dayNightCycle.setHour(anchor.hour);
          dayNightCycle.setPaused(false);
        } else {
          dayNightCycle?.setPaused(true);
        }
        skyLooks?.setPreset(preset);
        try {
          window.localStorage.setItem(SKY_PRESET_STORAGE_KEY, preset);
        } catch {
          // Private windows keep the choice for this session only.
        }
      },
      onChange: (next) => {
        const previousMode = weatherSettings.weatherMode;
        Object.assign(weatherSettings, next);
        weatherController?.applySettings();
        if (weatherSettings.weatherMode !== 'off'
            && weatherSettings.weatherMode !== previousMode) {
          postProcessingController.notifyReactive(
            POST_PROCESSING_REACTIVE_EVENTS.WEATHER_STARTED,
          );
        }
      },
    })
    : null;
  resources.own(weatherUi);
  editorWorkspace.attachWorldDetails(roadsideDetailsUi.root, weatherUi?.element);

  const spellsEnabled = config.spells?.enabled !== false;
  const spellRuntime = spellsEnabled
    ? createSpellRuntime({
      vitals: playerVitals,
      combat,
      scene: terrainView.scene,
      getCamera: () => viewModeController.camera,
      isWalkMode: () => viewModeController.mode === PLAYER_MODE_WALK,
      subscribeViewMode: (listener) => viewModeController.subscribe(listener),
      isInputBlocked: () => gameplayOverlayController.isWorldInputBlocked(),
      raycastTerrain: (ray, maxRange) => raycastTerrainHeightfield(terrainView, ray, maxRange),
      // The grimoire's procedural VFX: terrain contact, origin snaps, sun and caster.
      groundHeight: (x, z) => terrainView.getWorldHeight(x, z),
      subscribeOriginShift: (listener) => terrainView.floatingOrigin.subscribe(listener),
      pressGround: (x, z, radius, strength, inner) => {
        stylizedSurface.meadowGrass?.spellGround?.pressDisc(x, z, radius, strength, inner);
        // Beyond the meadow: a ring wave on nearby water, a crater in snow and sand.
        pressSpellSurface(x, z, radius, strength, inner);
      },
      // Scorched, frosted or withered blades: the meadow carries the spell's mark.
      markGround: (x, z, radius, mark, strength, inner) => {
        const kind = GRASS_MARK[String(mark).toUpperCase()];
        if (kind !== undefined) stylizedSurface.meadowGrass?.spellGround?.markDisc(x, z, radius, kind, strength, inner);
      },
      getSceneLights: () => ({
        directional: stylizedSurface.skyView?.directional ?? null,
        hemisphere: stylizedSurface.skyView?.hemisphere ?? null,
      }),
      getCasterFeet: () => {
        const status = viewModeController.getPlayerFrameStatus();
        if (!status) return null;
        return {
          x: status.position.x,
          y: Number.isFinite(status.footY) ? status.footY : status.position.y,
          z: status.position.z,
        };
      },
      onMenuCast: (durationMs, spellId) => {
        viewModeUi.hud.notifySpellCast(durationMs, spellId);
      },
      onMenuActivity: () => {
        viewModeUi.hud.notifyHotbarActivity();
      },
      onCast: () => {
        postProcessingController.notifyReactive(
          POST_PROCESSING_REACTIVE_EVENTS.SPELL_STARTED,
        );
        characterView?.beginCastAlongCamera(
          SPELL_CAST_POSE_MS,
          viewModeController.camera,
          performance.now(),
        );
      },
      registerKeys: false,
    })
    : null;
  if (spellRuntime?.menu) viewModeUi.hud.attachSpellMenu(spellRuntime.menu);
  resources.own(spellRuntime);
  // Swamp gas catching on bog islands, through the grimoire's VFX (stylized/bog/BogVents.js).
  const bogVents = spellRuntime?.effects
    ? createBogVents({ vfx: spellRuntime.effects, terrainView, tileIds: config.waterDomain.bog?.tileIds ?? [] })
    : null;
  spellKeyHandler = spellRuntime
    ? (event) => spellRuntime.handleKeyDown(event)
    : null;
  // Azgaar burgs as walkable kit towns (src/editor/towns), when opted in.
  const townWalkerFooting = { x: 0, z: 0, footY: 0, grounded: false, waterState: PLAYER_WATER_DRY };
  const townWalker = { x: 0, y: 0, z: 0 };
  const townFocus = { x: 0, y: 0, z: 0 };
  const townRuntime = kitTowns ? createTownRuntime({
    terrainView,
    getGenerator: () => worldStore.generator,
    tileSize: config.map.tileSize,
    baseUrl: import.meta.env.BASE_URL,
    // Same snow the terrain draws, so a town in snowy country gets the frost skin.
    sampleSnow: levelGroundSnowAt,
    getFocusCanonical: () => {
      viewModeController.readFocusWorld(townFocus);
      return floatingOrigin.toCanonical(townFocus.x, townFocus.z);
    },
    getCameraCanonical: () => {
      const position = viewModeController.camera?.position;
      return position ? floatingOrigin.toCanonical(position.x, position.z) : null;
    },
    duskProvider: () => duskFromSky(stylizedSurface?.skyView),
    canInteract: () => !viewModeController.paused && !gameplayOverlayController.isWorldInputBlocked(),
    getWalkerCanonical: () => {
      if (viewModeController.mode !== PLAYER_MODE_WALK) return null;
      const footing = playerController.readFooting(townWalkerFooting);
      const canonical = floatingOrigin.toCanonical(footing.x, footing.z);
      townWalker.x = canonical.x;
      townWalker.y = footing.footY;
      townWalker.z = canonical.z;
      return townWalker;
    },
  }) : null;
  if (townRuntime) {
    terrainView.townRuntime = townRuntime;
    resources.own(townRuntime);
    townKeyHandler = (event) => townRuntime.handleKey(event);
  }
  if (import.meta.env.DEV) {
    window.__editor = {
      controller,
      playerHud: viewModeUi.hud,
      objectMap,
      objectView,
      godsEndAssets,
      roadsideDetails,
      settlementView,
      footstepLoops,
      towns: townRuntime,
      settlementAmbience,
      worldMapController,
      gameplayOverlayController,
      inventoryController,
      inventoryStore,
      inventoryUi,
      mining,
      config,
      ui,
      proceduralWorkshop,
      constructionStore,
      constructionView,
      constructionSpatialIndex,
      godRays: terrainView.godRays,
      stylizedSurface,
      sceneSettingsRuntime,
      terrainView,
      viewModeController,
      cameraCutCoordinator,
      playerEntry,
      playerController,
      thirdPersonCamera,
      characterView,
      worldWind,
      waterfallMist,
      worldSoundscape,
      surfaceWetness,
      requestWeatherSnap,
      wetnessField,
      snowCover,
      sandCover,
      snowField,
      skyLooks,
      fallingLeaves,
      snowPowder,
      worldAmbience,
      groundDeformation: { stampFootprint, stampDisc, readDeformationTexel, groundDeformationUniforms },
      waterInteraction,
      biomeSurface,
      weatherSettings,
      weatherController,
      spellRuntime,
      postProcessingStore,
      applyPostProcessingCaptureMode(mode = {}) {
        if (mode.weather && weatherSettings && weatherController) {
          weatherSettings.weatherMode = mode.weather;
          weatherSettings.weatherIntensity = Math.max(
            weatherSettings.weatherIntensity,
            1.1,
          );
          weatherController.applySettings({ snap: true });
        }
        if (mode.night && stylizedSurface?.skyView?.directional) {
          stylizedSurface.skyView.directional.intensity = Math.min(
            stylizedSurface.skyView.directional.intensity,
            0.08,
          );
          if (stylizedSurface.skyView.hemisphere) {
            stylizedSurface.skyView.hemisphere.intensity = Math.min(
              stylizedSurface.skyView.hemisphere.intensity,
              0.12,
            );
          }
        }
        if (mode.spell && spellRuntime?.cast) {
          spellRuntime.cast('fire');
          spellRuntime.cast('water');
        }
      },
    };
  }
  if (perfQaConfig?.scenarioId === 'object-town') {
    createObjectTownQaScene({
      target: perfQaConfig.buildingCount,
      proceduralAssetManager,
      objectMap,
      objectView,
    });
  }

  releaseAssetProgress();
  if (window.location.search.includes('qaRecovery=1')) console.log('Recovery boot: prewarm');
  boot.start('prewarm', 'Compiling shaders — this is the long one');
  let finishWaterPrewarm = null;
  const trace = assetStartupTelemetry.trace;
  try {
    trace.measureSync('warmup.streamingTextures', () => stylizedSurface.prewarmStreamingResources(terrainView.renderer));
    finishWaterPrewarm = stylizedSurface.beginWaterRefractionPrewarm();
    worldWind.update(0, editorCamera.camera.position, terrainView.floatingOrigin.getState(), null);
    worldWind.render(terrainView.renderer);
    await startup.wait(trace.measure('warmup.character', async () => characterView?.prewarm(terrainView.renderer, playerController.camera)));

    const useNestedParallelWarmup = terrainView.renderer.backend?.isWebGPUBackend === true
      && !postProcessingController.isBypassed();
    if (!useNestedParallelWarmup) {
      // Standalone compileAsync passes are only needed when WebGPU nested post-processing
      // warmup is unavailable; otherwise withSceneWarmup below compiles spells, weather,
      // water refraction, and post-processing in the real nested render contexts.
      await startup.wait(trace.measure('warmup.spells', async () => spellRuntime?.precompile?.(terrainView.renderer)));
      await startup.wait(trace.measure('warmup.initialScene', async () => {
        const warmed = await weatherController?.precompile(terrainView.renderer, editorCamera.camera);
        if (!warmed) await terrainView.renderer.compileAsync(terrainView.scene, editorCamera.camera);
      }));
      if (finishWaterPrewarm) {
        trace.measureSync('warmup.waterRefraction', () => terrainView.renderer.render(terrainView.scene, editorCamera.camera));
      }
      await startup.wait(trace.measure('warmup.postCompile', () => postProcessingController.precompile(editorCamera.camera)));
    }

    // Defer dormant (count === 0) biome/fallback/detail instanced pools and empty flower slots
    // from synchronous boot compilation when StreamedDrawPreparation is enabled; they compile
    // asynchronously on first non-zero population instead of building hundreds of unused shaders.
    const deferDormantInstanced = config.exploration.drawPreparation?.enabled
      ? (object) => typeof object.name === 'string' && (
        (object.isInstancedMesh === true && object.count === 0 && (
          object.name.startsWith('stylized-pine-impostor')
          || object.name.startsWith('stylized-pine-near')
          || object.name.startsWith('stylized-pine-proxy')
          || object.name.startsWith('stylized-bush-near')
          || object.name.startsWith('stylized-bush-proxy')
          || object.name.startsWith('stylized-rock-near')
          || object.name.startsWith('stylized-rock-proxy')
          || object.name.startsWith('stylized-rock-snowcap')
          || object.name.startsWith('stylized-groundDetail')
          || object.name.startsWith('stylized-forestDebris')
          || object.name.startsWith('stylized-tropicalPlant')
          || object.name.startsWith('stylized-aquaticPlant')
          || object.name.startsWith('stylized-shoreLife')
        ))
        || (object.name.startsWith('stylized-flowers-') && !object.visible && object.geometry?.instanceCount === 0)
      )
      : null;

    // Collect editor, full-scene player, and reflection pipelines together so WebGPU compiles
    // them concurrently on background compiler threads instead of awaiting each pass serially.
    const renderFullWarmup = () => withPreparationFrame(terrainView.renderer, null,
      () => withSceneWarmup(terrainView.scene, () => terrainView.prewarmPostProcessing(playerController.camera),
        { shouldDefer: deferDormantInstanced }));
    await startup.wait(trace.measure('warmup.parallelPipelines', () => {
      const pendingPipelines = [
        // The editor's orthographic camera needs its own variants. Meadow pages have no
        // instances yet, so reveal just them: warming the whole hidden scene for it cost ~1 s.
        ...collectRenderPipelines(terrainView.renderer, () => true, () => withPreparationFrame(terrainView.renderer, null,
          () => withSceneWarmup(terrainView.scene, () => terrainView.prewarmPostProcessing(editorCamera.camera),
            { only: object => typeof object.name === 'string' && object.name.startsWith('meadow-grass') }))),
        ...collectRenderPipelines(terrainView.renderer, () => true, renderFullWarmup),
        ...collectRenderPipelines(terrainView.renderer, () => true, () => withPreparationFrame(terrainView.renderer, null,
          () => withSceneWarmup(terrainView.scene, () => stylizedSurface.reflections?.prepareScene(stylizedSurface),
            { shouldDefer: deferDormantInstanced }))),
      ];
      return Promise.all(pendingPipelines);
    }));
    await startup.wait(trace.measure('warmup.actualPass', () => {
      const extraPipelines = collectRenderPipelines(terrainView.renderer, () => true, renderFullWarmup);
      return extraPipelines.length > 0 ? Promise.all(extraPipelines) : Promise.resolve();
    }));
    postProcessingController.invalidate(POST_PROCESSING_RESET_REASONS.MANUAL_RESET);
    trace.measureSync('warmup.waterCaptures', () => stylizedSurface.reflections?.prewarm(editorCamera.camera, stylizedSurface));
  } catch (error) {
    startup.throwIfLost();
    console.warn('Render pipeline pre-warm failed; pipelines will compile on demand.', error);
  } finally {
    finishWaterPrewarm?.();
  }
  const deferredWork = resources.own(new DeferredWorkBudget(config.exploration.frameBudget));
  const environmentPassSettings = config.exploration.environmentPasses;
  const environmentPasses = new EnvironmentalPassScheduler({
    ...environmentPassSettings,
    deadlineHygiene: environmentPassSettings.deadlineHygiene === true
      || new URLSearchParams(window.location.search).get('environmentDeadlineHygiene') === '1',
  });
  const particleSettings = terrainView.stylizedConfig?.enhancements;
  const environmentalParticles = particleSettings?.environmentalParticleAdmission
    ? new EnvironmentalParticleBudget(particleSettings.environmentalParticleBudget) : null;
  deferredWork.attachSurface(stylizedSurface);
  deferredWork.attachWorkerClient(worldStore.chunkWorker);
  terrainView.streamingBackpressure = () => deferredWork.backpressureActive;
  const publicationScheduler = new StreamingPublicationScheduler({
    agingIntervalMs: config.exploration.frameBudget.agingIntervalMs,
    starvationMs: config.exploration.frameBudget.starvationMs,
  });
  // Visual QA reports a per-pose timing breakdown, so it counts preparation like a perf run.
  const visualQaTimings = import.meta.env.DEV && new URLSearchParams(window.location.search).get('qaVisual') === '1';
  const drawPreparation = new StreamedDrawPreparation({ scene: terrainView.scene, renderer: terrainView.renderer,
    settings: config.exploration.drawPreparation, render: (camera, draws) => {
      terrainView.prewarmPostProcessing(camera);
      // Walking from the editor changes render path, which would compile these draws at once.
      if (camera === editorCamera.camera) {
        withPreparationFrame(terrainView.renderer, null, () => terrainView.prewarmPostProcessing(playerController.camera));
      }
      stylizedSurface.reflections?.prepareDraws(draws, [stylizedSurface.treeView, stylizedSurface.rockView,
        stylizedSurface.bushView, ...stylizedSurface.detailViews].map(view => view?.root));
    },
    initialInstanceBudget: terrainView.stylizedConfig?.enhancements?.initialInstanceUploadSlicing ? terrainView.stylizedConfig.enhancements.initialInstanceUploadBudget : null,
    diagnostics: Boolean(perfQaConfig) || visualQaTimings,
    invalidateHistory: () => postProcessingController.invalidate(POST_PROCESSING_RESET_REASONS.MANUAL_RESET) });
  resources.own(drawPreparation);
  drawPreparation.markInitialScene(); terrainView.drawPreparation = drawPreparation;
  const drawSettings = config.exploration.drawPreparation;
  const deferredDrawWarmup = new DeferredDrawWarmup({ scene: terrainView.scene, preparation: drawPreparation,
    families: drawSettings.warmFamilies, maxLeases: drawSettings.warmLeases, timeoutMs: drawSettings.warmTimeoutMs });
  resources.own(deferredDrawWarmup);
  deferredDrawWarmup.start();
  const notifyCut = cameraCutCoordinator.notifyCut;
  cameraCutCoordinator.notifyCut = () => {
    notifyCut();
    drawPreparation.beginLoading();
    publicationScheduler.invalidateGeneration();
  };
  // Queue full near-terrain compilation ahead of background impostor batches so
  // progressive startup swaps Medium -> Near as early as possible.
  terrainView.finishProgressiveStartupTerrain();
  stylizedSurface.treeView?.registerImpostorPreparation();
  if (perfQaConfig || visualQaTimings) {
    const reflections = stylizedSurface.reflections;
    const targets = new Map((reflections?.targets ?? []).map((target, index) => [target, `waterReflectionCube${index}`]));
    if (reflections?.planarTarget) targets.set(reflections.planarTarget, 'waterReflectionPlanar');
    creationDiagnostics.attachPerfCounters(targets, terrainView.scene, { lodSubmission: perfQaConfig?.lodSubmissionDiagnostics ?? false, preparation: drawPreparation });
  }
  // A scripted walk meets the people of the export on disk, whatever runs beside it.
  const metPeople = new ResidentMemory();
  const simulator = perfQaConfig || !config.exploration.worldSim.enabled ? null : new WorldSimulatorClient({
    config: sleepConfig.simulator, slain: slainPeople, met: metPeople,
    backend: createSimulatorBackend(sleepConfig.simulator, { maps: new URL(contentLibraryUrl('maps/manifest.json'), document.baseURI).href }),
  });
  const exploration = new ExplorationRuntime({ config, terrainView, viewModeController, container: ui.viewport,
    sceneLoader: stylizedSurface.sceneAssets?.loader,
    grass: () => stylizedSurface.meadowGrass ?? null,
    hud: viewModeUi.hud, bodies, wildlife: wildlifeConfig, combat, simulator, met: metPeople, onSleep: () => void sleep?.begin(), isNight: () => dayNightCycle?.night ?? false,
    onInstalled: (root) => drawPreparation.register(root),
    invalidateHistory: () => postProcessingController.invalidate(POST_PROCESSING_RESET_REASONS.ACTIVE_CAMERA_REPLACED) });
  resources.own(exploration);
  worldMusic = perfQaConfig ? null : new WorldMusic({
    config: musicConfig, audioBus, baseUrl: import.meta.env.BASE_URL,
    readScene: () => {
      const site = locations.runtime.activeSite;
      if (site) return { playing: true, site };
      const status = viewModeController.mode === PLAYER_MODE_WALK && !playerVitals.dead ? viewModeController.getPlayerFrameStatus() : null;
      if (!status) return { playing: false };
      const { position } = status, focus = terrainView.floatingOrigin.toCanonical(position.x, position.z);
      return {
        playing: true, battle: exploration.embattled(position, musicConfig.battle.reach),
        town: settlementView.enabled ? settlementView.nearestTown(focus) : null,
        place: settlementView.enabled ? settlementView.nearestOutpost(focus) : null,
        tile: worldSoundscape.commonTile(), night: Boolean(skyLooks?.night),
      };
    },
  });
  if (worldMusic) resources.own(worldMusic);
  simulated = { roster: exploration.residents.people, nameplate: exploration.nameplate };
  if (exploration.nameplate) {
    talk = resources.own(new TownspersonTalk({ controls: talkControls, config: TALK_CONFIG, parent: ui.viewport, overlays: gameplayOverlayController,
      nameplate: exploration.nameplate, store: new TalkStore({ config: TALK_CONFIG }), createEngine: startTalkEngine, createPanel: (options) => new TalkPanel(options) }));
  }
  const sleepCurtain = new SleepCurtain({ parent: ui.viewport, overlays: gameplayOverlayController });
  resources.own(sleepCurtain);
  sleep = new Sleep({
    config: sleepConfig, cycle: dayNightCycle, vitals: playerVitals, simulator, eyes: sleepCurtain,
    refusal: () => {
      const status = viewModeController.getPlayerFrameStatus();
      if (!status || viewModeController.paused || exploration.tour.active) return 'You cannot sleep now';
      if (!status.grounded || status.waterState !== PLAYER_WATER_DRY) return 'You need dry ground to sleep on';
      return exploration.inDanger(status.position, sleepConfig.clear) ? 'You cannot sleep with enemies near' : null;
    },
    onPeople: (people) => exploration.residents.people?.adopt(people),
    notify: (notice) => viewModeUi.hud.notify(notice),
  });
  if (import.meta.env.DEV && window.__editor) Object.assign(window.__editor, { exploration, worldMusic, deferredWork, drawPreparation });
  if (restoreState) await startup.wait(restoreEditorRecoveryState(restoreState, { controller, editorCamera, playerController, viewModeController, proceduralWorkshop }));
  boot.finish();
  if (import.meta.env.DEV && window.__editor) window.__editor.locations = locations.runtime;
  void locations.runtime.restore(window.location.search);

  if (import.meta.env.DEV && perfQaConfig?.scenarioId === 'marlne-tavern') {
    const { prepareTavernWalk } = await import('./editor/performance/qa/tavern/TavernApproach.js');
    const variant = new URLSearchParams(window.location.search).get('tavern') ?? 'open';
    terrainView.settlementQaRoute = await prepareTavernWalk({
      controller, terrainView, config, skyLooks, dayNightCycle, weatherController, weatherSettings, snowCover, stylizedSurface,
    }, variant);
  }
  if (perfQaConfig?.scenarioId === 'settlement-approach') {
    const { prepareSettlementApproach } = await import('./editor/performance/qa/SettlementApproachFixture.js');
    const burgId = Number(new URLSearchParams(window.location.search).get('burg')) || 18;
    terrainView.settlementQaRoute = await prepareSettlementApproach({ controller, terrainView, config, burgId });
  }
  if (perfQaConfig?.scenarioId === 'bog-cross') {
    const { prepareBogCross } = await import('./editor/performance/qa/BogCrossFixture.js');
    terrainView.settlementQaRoute = await prepareBogCross({ controller, terrainView, config });
  }
  if (perfQaConfig?.scenarioId === 'chunk-cross' && new URLSearchParams(window.location.search).get('qaEnvironmentLooks') === '1') {
    const { prepareEnvironmentLookFixture } = await import('./editor/performance/qa/EnvironmentLookFixture.js');
    prepareEnvironmentLookFixture(controller, perfQaConfig.spawn);
  }
  if (import.meta.env.DEV && Number.isFinite(perfQaConfig?.hour)) {
    const { setReviewLighting } = await import('./editor/performance/qa/ReviewLighting.js');
    await setReviewLighting({ dayNightCycle, weatherController, skyLooks, weatherSettings, snowCover, stylizedSurface },
      { hour: perfQaConfig.hour, weather: perfQaConfig.captureWeather ?? 'off' });
  }
  // An explicit `?yaw=` frames a fixture route from another angle (visual captures).
  if (terrainView.settlementQaRoute && new URLSearchParams(window.location.search).has('yaw')) {
    delete terrainView.settlementQaRoute.yawDegrees;
    delete terrainView.settlementQaRoute.route;
  }
  const perfQa = PerfQaHarness.fromLocation({
    viewModeController,
    playerController,
    terrainView,
    objectView,
    stylizedSurface,
    voxelPrototype,
    editorConfig: config,
  });
  resources.own(perfQa);
  const gpuAdmissionSettings = terrainView.stylizedConfig?.enhancements;
  const runtimeGpuProfiler = gpuTimingRequested() && !perfQa?.gpuProfiler?.enabled
    ? new GpuPassProfiler(terrainView.renderer, { requested: true, sampleEvery: gpuAdmissionSettings?.gpuAdmissionBudget?.sampleEvery ?? 8, retainHistory: false, staggerSamples: Boolean(stylizedSurface.farShadowAdmission || stylizedSurface.reflectionAdmission) }) : null;
  if (runtimeGpuProfiler) resources.own(runtimeGpuProfiler);
  const admissionGpuProfiler = runtimeGpuProfiler ?? perfQa?.gpuProfiler;
  if (gpuAdmissionSettings?.measuredGpuAdmission && admissionGpuProfiler?.enabled) {
    const gpuFeedback = new GpuPassFeedback(admissionGpuProfiler, gpuAdmissionSettings.gpuAdmissionBudget);
    resources.own(gpuFeedback);
    resources.defer(bindGpuFeedback(terrainView.renderer, gpuFeedback));
  }
  const auxiliaryGpuFeedback = gpuAdmissionSettings?.measuredGpuAdmission && admissionGpuProfiler?.enabled
    && (stylizedSurface.farShadowAdmission || stylizedSurface.reflectionAdmission)
    ? new AuxiliaryGpuFeedback(admissionGpuProfiler, gpuAdmissionSettings.gpuAdmissionBudget) : null;
  const gpuComputeBudget = gpuAdmissionSettings?.gpuComputeAdmission && terrainView.renderer.backend?.isWebGPUBackend
    ? new GpuComputeBudget(gpuAdmissionSettings.gpuComputeBudget) : null;
  if (gpuComputeBudget) resources.defer(bindComputeBudget(terrainView.renderer, gpuComputeBudget));
  const spatialOverlay = terrainView.stylizedConfig?.enhancements?.spatialPerformanceOverlay
    ? new SpatialPerformanceOverlay({ root, surface: stylizedSurface, settings: terrainView.stylizedConfig.enhancements.spatialOverlay, gpuProfiler: admissionGpuProfiler }) : null;
  if (spatialOverlay) resources.own(spatialOverlay);
  if (perfQa) {
    perfQa.mount(root);
    perfQa.publishApi();
    if (perfQa.config.autostart) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => perfQa.start());
      });
    }
  }

  const resizeObserver = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    terrainView.resize(width, height);
    viewModeController.resize(width, height);
  });
  resizeObserver.observe(ui.viewport);
  resources.defer(() => { resizeObserver.disconnect(); });

  if (import.meta.env.DEV && window.__editor) {
    window.__editor.skyRegion = skyRegion;
    window.__editor.skyLooks = skyLooks;
    window.__editor.dayNightCycle = dayNightCycle;
  }

  const partitionQaOverride = import.meta.env.DEV && new URLSearchParams(window.location.search).get('qaVisual') === '1'
    ? new URLSearchParams(window.location.search).get('qaWorldPartition') : null;
  const partitionConfig = partitionQaOverride === '0' || partitionQaOverride === '1'
    ? { ...config.worldPartition, enabled: partitionQaOverride === '1' } : config.worldPartition;
  const worldPartition = new WorldPartitionManager({
    cellSizeMeters: config.world.chunkSize * config.map.tileSize,
    invertZ: true,
    config: partitionConfig,
    worldConfig: config.world,
    hlodCoordinator,
  });
  worldPartition.registerProvider(new TerrainCellProvider({ worldStore, terrainView }));
  worldPartition.registerProvider(new VegetationCellProvider({ stylizedSurface }));
  worldPartition.registerProvider(new SettlementCellProvider({ settlementView }));
  worldPartition.registerProvider(new ConstructionCellProvider({
    constructionStore,
    constructionView,
    compoundHlodView: constructionCompoundHlodView,
  }));
  worldPartition.registerProvider(new ObjectCellProvider({
    objectMap,
    objectView,
    chunkSize: config.world.chunkSize,
  }));
  terrainView.worldPartition = worldPartition;
  resources.own(worldPartition);
  if (import.meta.env.DEV && window.__editor) {
    window.__editor.worldPartition = worldPartition;
    window.__editor.hlod = {
      coordinator: hlodCoordinator,
      horizonCuller: hlodHorizonCuller,
      constructionCompoundHlodView,
      rockClusterHlodView,
      canopyStandHlodView,
      regionalHlod,
    };
  }

  let active = true;
  let nextFrameRateDisplayAt = 0;
  let nextStreamingStatusAt = 0;
  let nextPredictiveRefreshAt = 0;
  let lastWeatherTimestamp = null;
  let lastCharacterTimestamp = null;
  const onVisibilityChange = () => {
    frameRateMeter.reset();
    deferredWork.resetTimingHistory();
    terrainView.resetVelocityPrediction();
    drawPreparation.priority.resetVelocity();
    publicationScheduler.resetWaitTimers();
    lastWeatherTimestamp = null;
    lastCharacterTimestamp = null;
    lastWindTimestamp = null;
    lastBiomeSurfaceSeconds = null;
    lastWetnessSeconds = null;
    nextFrameRateDisplayAt = 0;
    nextPredictiveRefreshAt = 0;
    if (document.hidden) {
      frameRateDisplay.update(null);
    }
    worldPartition.setDocumentHidden(document.hidden);
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  resources.defer(() => { document.removeEventListener('visibilitychange', onVisibilityChange); });

  const characterCentre = { x: 0, y: 0, z: 0 };
  const renderFocusScratch = { x: 0, z: 0 };
  const canonicalFocusScratch = { x: 0, z: 0 };
  const frameOriginScratch = { x: 0, z: 0 };
  const drawForwardScratch = { x: 0, z: 0 };
  const playerBodyScratch = { x: 0, y: 0, z: 0 };
  const wpForwardScratch = { x: 0, z: -1 };
  const wpCamPosScratch = { x: 0, z: 0 };
  const wpPrimarySourceScratch = {
    id: 'primary',
    type: STREAMING_SOURCE_TYPE.PLAYER,
    worldPosition: canonicalFocusScratch,
    velocity: terrainView.focusVelocity,
    forward: wpForwardScratch,
    safetyRadius: config.worldPartition.residency.safetyRadiusCells,
  };
  const wpCameraSourceScratch = {
    id: 'third-person-camera',
    type: STREAMING_SOURCE_TYPE.CAMERA,
    worldPosition: wpCamPosScratch,
    forward: wpForwardScratch,
    visibilityRadius: config.worldPartition.residency.retentionRadiusCells,
    priority: 0.5,
  };
  const publicationContext = { camera: null, canonicalFocus: null, frameTimestamp: 0 };
  const syncConstructionCounters = () => {
    PerfCounters.set('constructionModulesResident', constructionView.stats.modulesResident);
    PerfCounters.set('constructionModulesRebuilt', constructionView.stats.modulesRebuilt);
    PerfCounters.set('constructionModulesSkippedByHash', constructionView.stats.modulesSkippedByHash);
    PerfCounters.set('constructionQueueDepth', constructionView.stats.queueDepth);
    PerfCounters.set('constructionStones', constructionView.stats.stones);
    PerfCounters.set('constructionBuildMs', Math.round(constructionView.stats.buildMs));
    PerfCounters.set('constructionMaxBuildStepMs', constructionView.stats.maxBuildStepMs ?? 0);
    PerfCounters.set('constructionRecordsResident', constructionView.stats.recordsResident ?? 0);
    PerfCounters.set('constructionRecordsCandidates', constructionView.stats.recordsCandidates ?? 0);
    PerfCounters.set('constructionModulesNear', constructionView.stats.modulesNear);
    PerfCounters.set('constructionModulesCoarse', constructionView.stats.modulesCoarse);
    PerfCounters.set('constructionModulesShell', constructionView.stats.modulesShell);
    PerfCounters.set('constructionModulesCompound', constructionView.stats.modulesCompound ?? 0);
    PerfCounters.set('constructionLodTransitions', constructionView.stats.lodTransitions);
  };
  publicationScheduler.registerLane({
    key: 'terrain-commits',
    kind: 'terrain',
    basePriority: 0,
    isCurrent: () => !terrainView.disposed,
    hasWork: () => terrainView.commitQueue.size > 0,
    estimatedUploadBytes: () => terrainView.peekCommitUploadBytes(),
    runSlice: ({ shouldYield, budget, starvedBudgetMs }) => {
      const commitBudgetMs = Math.max(
        budget.available(terrainView.commitQueue.commitBudgetMs),
        starvedBudgetMs ?? 0,
      );
      if (commitBudgetMs <= 0) return StreamingTaskResult.CONTINUE;
      const result = terrainView.flushUploadQueue({
        maxCommits: terrainView.adaptiveCommitBudget(),
        budgetMs: commitBudgetMs,
        maxUploadBytes: budget.remainingUploadBytes(),
        canPublishUpload: bytes => budget.canPublish(bytes),
        shouldYield,
      });
      return result.remaining > 0 ? StreamingTaskResult.CONTINUE : StreamingTaskResult.DONE;
    },
  });
  publicationScheduler.registerLane({
    key: 'draw-preparation',
    kind: 'draw',
    basePriority: 5,
    priorityOffset: () => (drawPreparation.critical.size > 0 ? -10 : 0),
    holdsReservation: () => drawPreparation.reservation !== null,
    isCurrent: () => !drawPreparation.disposed,
    hasWork: () => drawPreparation.canPrepare,
    runSlice: ({ budget, starved, shouldYield, context }) => {
      drawPreparation.flushBudgeted(context.camera, budget, { starved, shouldYield });
      return drawPreparation.canPrepare ? StreamingTaskResult.CONTINUE : StreamingTaskResult.DONE;
    },
  });
  publicationScheduler.registerLane({
    key: 'construction',
    kind: 'construction',
    basePriority: 10,
    hasWork: () => constructionView.buildQueue.length > 0,
    runSlice: ({ shouldYield, budget, starvedBudgetMs }) => {
      constructionView.update({
        budgetMs: Math.max(budget.available(Number.POSITIVE_INFINITY), starvedBudgetMs ?? 0),
        shouldYield,
      });
      syncConstructionCounters();
      return constructionView.buildQueue.length > 0 ? StreamingTaskResult.CONTINUE : StreamingTaskResult.DONE;
    },
  });
  publicationScheduler.registerLane({
    key: 'settlements',
    kind: 'settlement',
    basePriority: 15,
    hasWork: () => Boolean(settlementView.enabled && settlementView.hasPendingWork?.()),
    runSlice: ({ shouldYield, budget, context }) => {
      settlementView.update(context.canonicalFocus, context.frameTimestamp, shouldYield, context.camera, budget);
      return settlementView.hasPendingWork?.() ? StreamingTaskResult.CONTINUE : StreamingTaskResult.DONE;
    },
  });
  publicationScheduler.registerLane({
    key: 'far-terrain',
    kind: 'terrain',
    basePriority: 20,
    hasWork: () => macroFarTerrain.getPreparationStatus?.().ready === false,
    runSlice: ({ shouldYield }) => {
      macroFarTerrain.update(shouldYield);
      const backdropActive = macroFarTerrain.isActive();
      if (backdropActive !== farViewActive) {
        farViewActive = backdropActive;
        applyViewDistance(backdropActive);
      }
      return macroFarTerrain.getPreparationStatus?.().ready === false
        ? StreamingTaskResult.CONTINUE : StreamingTaskResult.DONE;
    },
  });
  publicationScheduler.registerLane({
    key: 'roadside-details',
    kind: 'scenery',
    basePriority: 25,
    hasWork: () => Boolean(roadsideDetails.enabled),
    runSlice: ({ budget, starved, context }) => {
      if (starved) roadsideDetails.update(context.camera);
      else budget.tryRun(() => roadsideDetails.update(context.camera), 0.5);
      return StreamingTaskResult.DONE;
    },
  });
  publicationScheduler.registerLane({
    key: 'minimap',
    kind: 'ui',
    basePriority: 30,
    hasWork: () => Boolean(ui.minimap.request),
    runSlice: ({ budget }) => {
      ui.minimap.advance(budget);
      return ui.minimap.request ? StreamingTaskResult.CONTINUE : StreamingTaskResult.DONE;
    },
  });

  ui.minimap.budget = deferredWork;
  terrainView.minimapPreparation = ui.minimap;
  terrainView.queryWorkBudget = deferredWork;
  const loadFrameGate = createLoadFrameGate(window.location.search);
  // One slice of the world's loading without its frame, for a session that resumed inside a location.
  const loadSurfaceSlice = ({ timestamp, camera, canonical }) => {
    const stationary = { x: 0, z: 0 }, always = () => true;
    // Start-up leaves the loading screen's allowance on; here the player is playing.
    drawPreparation.endLoading();
    deferredWork.setWarmup(false);
    derivedCache.setLoading(false);
    labBuilder.setLoading(false);
    deferredWork.beginFrame();
    try {
      drawPreparation.beginFrame(deferredWork);
      deferredWork.run(() => stylizedSurface.beginFrame(timestamp));
      let partitionDesired = null;
      if (worldPartition.config.enabled) {
        Object.assign(wpPrimarySourceScratch, { type: STREAMING_SOURCE_TYPE.PLAYER, worldPosition: canonical, velocity: stationary });
        worldPartition.upsertSource(wpPrimarySourceScratch, timestamp);
        const budgetMs = deferredWork.available(config.worldPartition.scheduler.mainThreadBudgetMs);
        deferredWork.run(() => worldPartition.update({ now: timestamp, budgetMs, isIdle: true }));
        partitionDesired = worldPartition.lastDesired;
      }
      terrainView.updateStreamingFrame(canonical, timestamp, false, { velocity: stationary, partitionDesired });
      stylizedSurface.workBudgetMs = deferredWork.peek(stylizedSurface.frameBudgetMs);
      stylizedSurface.update(timestamp, camera, null);
      settlementView.update(canonical, timestamp, always, camera, deferredWork, 1);
      objectView.update(timestamp, camera, deferredWork);
      drawPreparation.priority.update(canonical, floatingOrigin.getState(), timestamp, { x: 0, z: -1 });
      Object.assign(publicationContext, { camera, canonicalFocus: canonical, frameTimestamp: timestamp });
      publicationScheduler.runFrame({ budget: deferredWork, context: publicationContext });
      drawPreparation.hidePending();
    } finally {
      deferredWork.endFrame();
    }
  };
  if (surfaceBehind) locations.runtime.surfaceLoad = new SurfaceBackgroundLoad({
    step: loadSurfaceSlice, renderer: terrainView.renderer, floatingOrigin,
    groundHeight: (x, z) => terrainView.getWorldHeight(x, z),
    isReady: () => {
      const { blockers } = readWorldReadiness({ terrainView, surface: stylizedSurface, playerController, camera: viewModeController.camera });
      return blockers.every((name) => name === 'collision' || name === 'reflections');
    },
  });
  const runWorldFrame = (timestamp, guard) => {

    const frameTimestamp = Number.isFinite(timestamp) ? timestamp : performance.now();
    // Every frame starts on the canvas. three r187's compileAsync puts back the
    // target and MRT it was called under each time it yields to the main thread,
    // so a compile into an offscreen target (the settlement surface baker) left
    // that target bound through ordinary frames: every post pass drew into it,
    // failed validation, and towns rendered nothing but terrain.
    terrainView.renderer.setRenderTarget(null);
    terrainView.renderer.setMRT?.(null);
    // Inside an instanced location the world is not drawn or advanced, but for its clock; it resumes where it stopped.
    // Nor is anything drawn while the next place is prepared behind the opaque curtain: those frames took three
    // quarters of the wait (2026-12-24).
    if (locations.runtime.active || locations.runtime.covered) {
      const locationSeconds = frameTimestamp / 1000;
      skyClock.advance(lastLocationSeconds === null ? 0 : Math.min(1, locationSeconds - lastLocationSeconds));
      lastLocationSeconds = locationSeconds;
      gpuComputeBudget?.suspend();
      environmentPasses.suspend();
      if (auxiliaryGpuFeedback && auxiliaryGpuFeedback.scope !== null) auxiliaryGpuFeedback.reset();
      stylizedSurface.auxiliaryGpuPressure = null;
      spatialOverlay?.update(frameTimestamp, true);
      runtimeGpuProfiler?.beginFrame(frameTimestamp);
      try { if (!locations.runtime.covered) locations.runtime.frame(frameTimestamp); }
      finally { runtimeGpuProfiler?.endFrame(); }
      viewModeUi.update(frameTimestamp);
      worldSoundscape.updateAway(locationSeconds);
      worldMusic?.update(locationSeconds);
      return;
    }
    lastLocationSeconds = null;
    guard.worldFrame = true;
    locations.runtime.surfaceFrame();
    if (environmentalParticles) {
      const pressure = PerfCounters.get('frameFixedCpuMs') + PerfCounters.get('frameDeferredCpuMs') > environmentalParticles.settings.frameCpuPressureMs
        || PerfCounters.get('framePublicationUploadBytes') > deferredWork.maxUploadBytes / 2;
      environmentalParticles.beginFrame(frameTimestamp, pressure);
    }
    gpuComputeBudget?.beginFrame(frameTimestamp);
    deferredWork.beginFrame();
    const profiling = perfQa?.beginFrame(frameTimestamp) ?? false;
    // A perf run measures after its own warmup, so only the app's load or entry curtain boosts outside one.
    const entryPreparing = playerEntry.state === 'PREPARING_WORLD'
      || playerEntry.state === 'PREPARING_ASSETS'
      || playerEntry.state === 'PREPARING_GPU';
    if (drawPreparation.loading && settlementView?.arriving) drawPreparation.holdLoading();
    const boosted = perfQa ? perfQa.warmingUp : (drawPreparation.loading || entryPreparing);
    deferredWork.setWarmup(boosted);
    derivedCache.setLoading(boosted);
    labBuilder.setLoading(boosted);
    stylizedSurface.reserveOverdueReflection(performance.now());
    drawPreparation.beginFrame(deferredWork);
    // Terrain pages unblock collision and scenery dependencies. Spend their
    // existing shared allowance before optional preparation can consume its floor.
    if (terrainView.commitQueue.size > 0) {
      const commitBudgetMs = deferredWork.available(terrainView.commitQueue.commitBudgetMs);
      if (commitBudgetMs > 0) {
        deferredWork.run(() => terrainView.flushUploadQueue({
          maxCommits: terrainView.adaptiveCommitBudget(),
          budgetMs: commitBudgetMs,
          maxUploadBytes: deferredWork.remainingUploadBytes(),
          canPublishUpload: bytes => deferredWork.canPublish(bytes),
          shouldYield: deferredWork.shouldYield,
        }));
      }
    }
    const groundTurn = reserveEnvironmentalGroundTurn(deferredWork, {
      valley: Boolean(terrainView.valleyFog?.patch?.job),
      ambient: Boolean(worldAmbience.preparing || worldAmbience.system.ground?.job),
    });
    if (profiling) perfQa.mark('terrainCommit');
    exploration.beforeMovement(frameTimestamp);
    deferredWork.run(() => stylizedSurface.beginFrame(frameTimestamp));
    if (profiling) perfQa.mark('placementPreparation');
    const averageFps = frameRateMeter.record(frameTimestamp);
    if (frameTimestamp >= nextFrameRateDisplayAt) {
      frameRateDisplay.update(averageFps);
      ui.grass.updateReadout({
        clumps: PerfCounters.get('grassLastChunkClumps'),
        blades: PerfCounters.get('grassLastChunkEffectiveBlades'),
        triangles: PerfCounters.get('grassLastChunkTriangles'),
        fps: averageFps,
      });
      nextFrameRateDisplayAt = frameTimestamp + FRAME_RATE_DISPLAY_INTERVAL_MS;
    }

    constructionView.updateLod(viewModeController.camera, terrainView.viewportHeight);
    constructionView.update({ budgetMs: 0, shouldYield: () => true });
    syncConstructionCounters();
    if (profiling) perfQa.mark('construction');

    if (import.meta.env.DEV) window.__worldVisualQa?.beforeMovement(frameTimestamp);
    viewModeController.update(frameTimestamp);
    cameraCutCoordinator.recoverIfReady();
    ui.minimap.setHeading(viewModeController.getHeading());
    viewModeUi.update();
    if (profiling) perfQa.mark('player');

    terrainView.restingEye?.update(viewModeController.camera, frameTimestamp, viewModeController.mode === PLAYER_MODE_WALK);
    const framePlayerStatus = viewModeController.getPlayerFrameStatus();
    const renderFocus = viewModeController.readFocusWorld(renderFocusScratch);
    const rebase = terrainView.updateFloatingOrigin(renderFocus);
    if (rebase) {
      PerfCounters.inc('floatingOriginSnaps');
      shiftWorldForOrigin(rebase);
      viewModeController.readFocusWorld(renderFocus);
    }
    if (profiling) perfQa.mark('floatingOrigin');
    townRuntime?.update(frameTimestamp, deferredWork);
    if (profiling) perfQa.mark('towns');

    if (characterView) {
      const walking = viewModeController.mode === PLAYER_MODE_WALK
        && !viewModeController.paused;
      // `captureHidden`: a visual QA capture keeps the player's body and shadow out of frame.
      const wantVisible = walking && !characterView.captureHidden
        && (viewModeController.isThirdPerson || characterInFirstPerson);
      if (characterView.visible !== wantVisible) characterView.setVisible(wantVisible);
      setBodySeenFromInside(!viewModeController.isThirdPerson);
      if (wantVisible) {
        const deltaSeconds = lastCharacterTimestamp === null
          ? 0
          : (frameTimestamp - lastCharacterTimestamp) / 1000;
        characterView.update(
          deltaSeconds,
          framePlayerStatus,
          frameTimestamp,
        );
      }
      lastCharacterTimestamp = wantVisible ? frameTimestamp : null;
      const occluding = wantVisible && viewModeController.isThirdPerson;
      if (occluding) {
        const footY = Number.isFinite(framePlayerStatus.footY)
          ? framePlayerStatus.footY
          : framePlayerStatus.position.y;
        characterCentre.x = framePlayerStatus.position.x;
        characterCentre.y = footY + characterView.height * 0.55;
        characterCentre.z = framePlayerStatus.position.z;
      }
      updateCharacterOcclusion({
        renderer: terrainView.renderer,
        camera: viewModeController.camera,
        target: occluding ? characterCentre : null,
        height: characterView.height,
        pixelScale: postProcessingController.graph?.sceneResolutionScale ?? 1,
        enabled: occluding,
      });
      if (profiling) perfQa.mark('character');
    }

    heldLight.update(viewModeController.mode === PLAYER_MODE_WALK && !playerVitals.dead && !characterView?.captureHidden,
      viewModeController.camera, viewModeController.isThirdPerson ? characterView : null, frameTimestamp);
    mining?.update(frameTimestamp, {
      walking: viewModeController.mode === PLAYER_MODE_WALK && !viewModeController.paused && !playerVitals.dead,
      camera: viewModeController.camera, body: viewModeController.isThirdPerson ? characterView : null, idle: !deferredWork.backpressureActive,
    });
    const backdropActive = macroFarTerrain.isActive();
    if (profiling) perfQa.mark('farTerrain');
    if (backdropActive !== farViewActive) {
      farViewActive = backdropActive;
      applyViewDistance(backdropActive);
    }

    const canonicalFocus = floatingOrigin.writeCanonical(
      renderFocus.x,
      renderFocus.z,
      canonicalFocusScratch,
    );
    const forcePredictiveRefresh = frameTimestamp >= nextPredictiveRefreshAt;
    if (forcePredictiveRefresh) {
      nextPredictiveRefreshAt = frameTimestamp + TERRAIN_PREFETCH_REFRESH_MS;
    }
    try {
      const streamingFocus = exploration.tour.preloadFocus() ?? canonicalFocus;
      if (worldPartition.config.enabled) {
        const velocity = terrainView.calculateVelocity(streamingFocus, frameTimestamp);
        let partitionDesired = null;
        try {
          wpPrimarySourceScratch.type = viewModeController.mode === PLAYER_MODE_WALK
            ? STREAMING_SOURCE_TYPE.PLAYER
            : viewModeController.mode === PLAYER_MODE_FLY
              ? STREAMING_SOURCE_TYPE.VEHICLE
              : STREAMING_SOURCE_TYPE.EDITOR;
          const camElems = viewModeController.camera.matrixWorld.elements;
          wpForwardScratch.x = -camElems[8];
          wpForwardScratch.z = -camElems[10];
          wpPrimarySourceScratch.worldPosition = streamingFocus;
          wpPrimarySourceScratch.velocity = velocity;
          worldPartition.upsertSource(wpPrimarySourceScratch, frameTimestamp);
          if (viewModeController.mode === PLAYER_MODE_WALK && viewModeController.isThirdPerson) {
            const camPos = viewModeController.camera.position;
            const originState = floatingOrigin.readState(frameOriginScratch);
            wpCamPosScratch.x = camPos.x + originState.x;
            wpCamPosScratch.z = camPos.z + originState.z;
            worldPartition.upsertSource(wpCameraSourceScratch, frameTimestamp);
          } else {
            worldPartition.removeSource('third-person-camera');
          }
          const wpSpeed = Math.hypot(velocity.x, velocity.z);
          const partitionBudget = deferredWork.available(config.worldPartition.scheduler.mainThreadBudgetMs);
          deferredWork.run(() => worldPartition.update({
            now: frameTimestamp,
            budgetMs: partitionBudget,
            isIdle: wpSpeed <= 0.5,
          }));
          partitionDesired = worldPartition.lastDesired;
        } finally {
          terrainView.updateStreamingFrame(streamingFocus, frameTimestamp, forcePredictiveRefresh, {
            velocity,
            partitionDesired,
          });
        }
      } else {
        terrainView.updateStreamingFrame(streamingFocus, frameTimestamp, forcePredictiveRefresh);
      }
    } catch (error) {
      console.error('Terrain streaming update failed.', error);
    }
    if (profiling) perfQa.mark('streaming');

    // The player's feet, in render space like the layers' own state, for the layers
    // that react to the body standing in them. A paused or non-walking view passes
    // null, which lets what the body pressed stand back up rather than freezing it.
    const bodyStatus = viewModeController.mode === PLAYER_MODE_WALK && !viewModeController.paused
      ? framePlayerStatus
      : null;
    const playerBody = bodyStatus ? playerBodyScratch : null;
    if (bodyStatus) {
      playerBody.x = bodyStatus.position.x;
      playerBody.y = Number.isFinite(bodyStatus.footY) ? bodyStatus.footY : bodyStatus.position.y;
      playerBody.z = bodyStatus.position.z;
    }
    stylizedSurface.workBudgetMs = deferredWork.peek(stylizedSurface.frameBudgetMs);
    stylizedSurface.update(frameTimestamp, viewModeController.camera, playerBody);
    environmentLookRenderer.update();
    editorWorkspace.environment.draw();
    exploration.update(frameTimestamp, canonicalFocus, playerBody, deferredWork);
    // Keep lightweight settlement uniforms/site discovery synced here; deferred
    // slice work is arbitrated by publicationScheduler below.
    const hlodViewportHeight = terrainView.viewportHeight ?? terrainView.renderer?.domElement?.height ?? 0;
    const hlodScale = hlodBudget.update(frameTimestamp);
    if (profiling) PerfCounters.set('hlodErrorScale', hlodScale);
    const shouldYieldHlod = () => deferredWork.shouldYield();
    deferredWork.tryRun(() => hlodHorizonCuller.advance(canonicalFocus, shouldYieldHlod));
    settlementView.update(canonicalFocus, frameTimestamp, () => true, viewModeController.camera, deferredWork, hlodScale);
    constructionCompoundHlodView.update(canonicalFocus, frameTimestamp, viewModeController.camera, hlodViewportHeight, shouldYieldHlod, hlodScale);
    rockClusterHlodView.update(canonicalFocus, frameTimestamp, viewModeController.camera, hlodViewportHeight, shouldYieldHlod, hlodScale);
    canopyStandHlodView.update(canonicalFocus, frameTimestamp, viewModeController.camera, hlodViewportHeight, shouldYieldHlod, hlodScale);
    regionalHlod?.update(canonicalFocus, frameTimestamp, viewModeController.camera, hlodViewportHeight, hlodScale, shouldYieldHlod);
    if (profiling) hlodCoordinator.verifyNoHoles();
    hlodCoordinator.publishToPerfCounters();
    const nearestTown = settlementView.enabled ? settlementView.nearestTown(canonicalFocus) : null;
    settlementAmbience.update(frameTimestamp / 1000, nearestTown, Boolean(skyLooks?.night));
    settlementGroundBounce.update(nearestTown ?? townRuntime?.streamer.nearestTown(canonicalFocus) ?? null,
      stylizedSurface?.skyView?.look);
    if (profiling) perfQa.mark('stylized');

    if (weatherController) {
      const camera = viewModeController.camera;
      const effectCenter = camera.position;
      const deltaSeconds = lastWeatherTimestamp == null
        ? 0
        : Math.min(0.05, Math.max(0, (frameTimestamp - lastWeatherTimestamp) / 1000));
      lastWeatherTimestamp = frameTimestamp;
      weatherController.update(
        deltaSeconds,
        frameTimestamp * 0.001,
        camera.position,
        effectCenter,
        environmentalParticles,
      );
    }
    spellRuntime?.update(frameTimestamp);
    bogVents?.tick(frameTimestamp, canonicalFocus);
    if (profiling) perfQa.mark('weatherSpells');

    objectView.update(frameTimestamp, viewModeController.camera, deferredWork);
    if (profiling) perfQa.mark('objects');

    voxelPrototype.update(canonicalFocus);
    if (profiling) perfQa.mark('voxel');

    if (frameTimestamp >= nextStreamingStatusAt) {
      ui.renderStreamingStatus(terrainView.getStreamingStatus());
      nextStreamingStatusAt = frameTimestamp + 250;
    }
    for (const listener of streamingFrameListeners) listener();
    const windCamera = viewModeController.camera.position;
    const frameOrigin = terrainView.floatingOrigin.readState(frameOriginScratch);
    worldWind.update(
      lastWindTimestamp === null ? 0 : (frameTimestamp - lastWindTimestamp) / 1000,
      windCamera,
      frameOrigin,
      {
        enabled: weatherEnabled && weatherSettings.weatherMode !== 'off',
        windX: weatherSettings.weatherWindX,
        windZ: weatherSettings.weatherWindZ,
        intensity: weatherSettings.weatherIntensity,
        storm: stormFrame().wind,
      },
    );
    lastWindTimestamp = frameTimestamp;
    // The offshore FFT follows the same resolved wind (storm curves included).
    oceanWeatherScratch.enabled = weatherEnabled && weatherSettings.weatherMode !== 'off';
    oceanWeatherScratch.directionDegrees = worldWind.directionDegrees;
    oceanWeatherScratch.intensity = worldWind.intensity;
    stylizedSurface.setOceanWeather(oceanWeatherScratch);
    worldWind.render(terrainView.renderer, environmentPasses, deferredWork);
    waterfallMist.update(frameTimestamp / 1000, viewModeController.camera, environmentalParticles);
    updateGroundDeformation(frameTimestamp / 1000);
    snowWakeRecorder.update(frameTimestamp / 1000, snowWakeBody());
    const frameWeatherAudio = weatherAudioLevels();
    updateSeaState({
      timeSeconds: frameTimestamp / 1000,
      storm: seaStormForWeather(),
      rain: frameWeatherAudio.rain,
      weather: oceanWeatherScratch,
      seaLevel: worldStore.generator?.seaLevel,
    });
    const surfaceSeconds = frameTimestamp / 1000;
    const surfaceDelta = lastBiomeSurfaceSeconds === null ? 0 : Math.min(1, surfaceSeconds - lastBiomeSurfaceSeconds);
    lastBiomeSurfaceSeconds = surfaceSeconds;
    const surfaceLook = biomeSurface.update(surfaceDelta, {
      x: viewModeController.camera.position.x + frameOrigin.x,
      z: viewModeController.camera.position.z + frameOrigin.z,
    });
    setGroundDeformationRegion(surfaceLook.prints);
    updateSeaState({ water: surfaceLook.water });
    // Rain stipples every pool on top of the biome's own drops.
    waterInteraction.update(surfaceSeconds, viewModeController.mode === PLAYER_MODE_WALK && !viewModeController.paused,
      { ...surfaceLook.ripples, drops: surfaceLook.ripples.drops + frameWeatherAudio.rain * 24 });
    worldSoundscape.update(frameTimestamp / 1000, viewModeController.camera);
    worldMusic?.update(frameTimestamp / 1000);
    footstepLoops.update(frameTimestamp / 1000, footstepLoopBody());
    const frameSeconds = frameTimestamp / 1000;
    const frameDelta = lastWetnessSeconds === null ? 0 : Math.min(1, frameSeconds - lastWetnessSeconds);
    lastWetnessSeconds = frameSeconds;
    const groundStorm = stormFrame();
    const weatherSnap = groundSnap || weatherSnapFrames > 0;
    if (weatherSnapFrames > 0) weatherSnapFrames -= 1;
    surfaceWetness.update(weatherSnap ? 1e6 : frameDelta, frameWeatherAudio.rain, stylizedSurface.skyView?.sunDirectionValue?.y);
    wetnessField?.update(viewModeController.camera.position, frameOrigin, deferredWork, environmentPasses);
    wetnessField?.render(terrainView.renderer, frameSeconds, stylizedSurface.skyView?.sunDirectionValue, frameOrigin, environmentPasses, deferredWork);
    stormSnowCoverUniform.value = weatherSnap
      ? snowCover.snap(groundStorm.snow)
      : snowCover.update(frameDelta, groundStorm.snow, groundStorm.snowShare);
    const sandstorm = weatherController?.sandstorm ?? 0;
    stormSandCoverUniform.value = weatherSnap ? sandCover.snap(sandstorm) : sandCover.update(frameDelta, sandstorm);
    snowField?.update(frameDelta, viewModeController.camera.position, frameOrigin,
      { cover: snowCover.value, melting: snowCover.melting, snowFall: Math.min(1, groundStorm.snow), snap: weatherSnap,
        // A held cover (QA) holds its streaks still too.
        sandCover: sandCover.value, sandFall: sandCover.frozen ? 0 : Math.min(1, sandstorm) }, environmentPasses, deferredWork);
    snowField?.render(terrainView.renderer, environmentPasses, deferredWork);
    const deformPlayerRender = viewModeController.camera.position;
    gpuSnowDeform.update(
      frameDelta,
      { x: deformPlayerRender.x + frameOrigin.x, z: deformPlayerRender.z + frameOrigin.z },
      deformPlayerRender,
      { enabled: snowCountry.value > 0.05 || snowCover.value > 0.05 },
    );
    stormRainUniform.value = frameWeatherAudio.rain;
    stormSnowFallUniform.value = Math.min(1, groundStorm.snow);
    stormLevelUniform.value = groundStorm.storm;
    skyLooks?.setStorm(stormFrame());
    const snowCountryWeight = snowCountry.update(frameDelta, viewModeController.camera);
    skyLooks?.setSnowCountry(snowCountryWeight);
    skyLooks?.setRegion(skyRegion.update(frameDelta, viewModeController.camera));
    weatherController?.setRegionalSnow(snowCountry.snowfall);
    terrainView.godRays.setShaftAtmosphere(snowCountryWeight);
    terrainView.streetAir?.update({
      camera: viewModeController.camera, timestamp: frameTimestamp, origin: frameOrigin,
      walking: viewModeController.mode === PLAYER_MODE_WALK,
      dusk: duskFromSky(stylizedSurface.skyView),
      ground: framePlayerStatus?.footY ?? framePlayerStatus?.position?.y ?? null,
      heightAt: (x, z) => terrainView.getCanonicalHeight(x, z),
      fog: terrainView.scene.fog.color,
      stillness: 1 - Math.min(1, stormFrame().wind ?? 0),
      lamps: () => settlementView.lamps(),
    });
    skyClock.advance(frameDelta);
    stylizedSurface.skyView?.setLightningFlash(weatherController?.lightning.flash ?? 0);
    // The gorge mist's local height patch and colours, from the sky the look just
    // wrote. Weighted by how misty the place's air is (regionalSkyLook): snow
    // country keeps a little of it in its gorges even in dry air, and damp
    // country anywhere fills its valleys.
    const valleyMist = skyLooks?.current?.mist ?? 0;
    terrainView.updateValleyFog({
      budget: groundTurn.valley,
      pressured: terrainView.stylizedConfig?.enhancements?.environmentalFragmentAdmission && (
        PerfCounters.get('frameFixedCpuMs') + PerfCounters.get('frameDeferredCpuMs') > terrainView.stylizedConfig.enhancements.environmentalFragmentBudget.frameCpuPressureMs
        || PerfCounters.get('framePublicationUploadBytes') > deferredWork.maxUploadBytes / 2),
      focus: viewModeController.camera.position,
      origin: frameOrigin,
      timeSeconds: frameSeconds,
      weight: Math.max(snowCountryWeight * (0.35 + 0.65 * valleyMist), valleyMist * 0.85),
      sunDirection: stylizedSurface.skyView?.sunDirectionValue,
      sunColor: skyLooks?.current?.directionalColor,
      fogColor: skyLooks?.current?.fogColor,
    });
    snowPowder.update(frameSeconds);
    worldAmbience.update(frameDelta, {
      particles: environmentalParticles,
      budget: groundTurn.ambient,
      camera: viewModeController.camera,
      walking: viewModeController.mode === PLAYER_MODE_WALK,
      orbitFocus: renderFocus,
      weather: {
        enabled: weatherEnabled,
        mode: weatherSettings.weatherMode,
        intensity: weatherSettings.weatherIntensity,
        windX: weatherSettings.weatherWindX,
        windZ: weatherSettings.weatherWindZ,
        storm: stormFrame().wind,
      },
      skyPreset: skyLooks?.preset ?? 'configured',
      night: Boolean(skyLooks?.night),
      snowCountry: snowCountryWeight,
      player: characterView,
    });
    groundTurn.cancel();
    fallingLeaves.update(
      frameSeconds,
      frameDelta,
      viewModeController.camera,
      weatherEnabled && weatherSettings.weatherMode !== 'off'
        ? { x: weatherSettings.weatherWindX, z: weatherSettings.weatherWindZ }
        : { x: 0.3, z: 0.1 },
      viewModeController.mode === PLAYER_MODE_WALK,
    );
    const drawOrigin = floatingOrigin.readState?.(frameOriginScratch) ?? floatingOrigin.getState();
    const viewMatrix = viewModeController.camera.matrixWorld.elements;
    drawForwardScratch.x = -viewMatrix[8]; drawForwardScratch.z = -viewMatrix[10];
    drawPreparation.priority.update(canonicalFocus, drawOrigin, frameTimestamp, drawForwardScratch);
    if (stylizedSurface.variantResidency) {
      const predicted = drawPreparation.priority.predicted;
      const chunkMeters = terrainView.worldStore.chunkSize * terrainView.worldStore.tileSize;
      stylizedSurface.variantResidency.predictedFocus = {
        chunkX: Math.floor(predicted.x / chunkMeters), chunkZ: Math.floor(-predicted.z / chunkMeters),
      };
    }
    deferredDrawWarmup.update({ paused: deferredWork.backpressureActive });
    publicationContext.camera = viewModeController.camera;
    publicationContext.canonicalFocus = canonicalFocus;
    publicationContext.frameTimestamp = frameTimestamp;
    publicationScheduler.runFrame({ budget: deferredWork, context: publicationContext });
    terrainView.updateTerrainMaterialProfiles();
    if (profiling) perfQa.mark('ambiencePreparation');
    drawPreparation.hidePending();
    roadsideDetails.editingVisible = viewModeController.mode === PLAYER_MODE_EDIT && !gameplayOverlayController.isWorldInputBlocked();
    roadsideDetailsUi.update();
    if (import.meta.env.DEV) {
      window.__worldVisualQa?.visualDiagnostics.syncMaterials();
      window.__worldVisualQa?.syncVegetationGraph();
    }
    runtimeGpuProfiler?.beginFrame(frameTimestamp);
    const diagnostics = postProcessingController.settings?.diagnostics;
    const auxiliaryScope = auxiliaryGpuFeedback && getUnderwaterBlend() === 0
      && !(diagnostics?.enabled && diagnostics.debugView !== 'final')
      ? `world:${viewModeController.camera.uuid}:${terrainView.worldStore.revision ?? 0}:${terrainView.godRays.technique}:${terrainView.godRays.enabled}:${postProcessingController.settings?.enabled}` : null;
    if (auxiliaryGpuFeedback) {
      stylizedSurface.auxiliaryGpuPressure = auxiliaryGpuFeedback.read(auxiliaryScope, frameTimestamp);
      admissionGpuProfiler.beginGameplay(auxiliaryScope);
    }
    let mainRendered = false;
    guard.rendered = true;
    // A QA run waiting for the world looks at nothing yet: most of those frames go to the load.
    const unattended = perfQa ? perfQa.warmingUp : Boolean(import.meta.env.DEV && window.__worldVisualQa?.settling);
    try {
      if (loadFrameGate.draws(unattended)) { terrainView.render(viewModeController.camera); mainRendered = true; }
    } finally {
      if (auxiliaryGpuFeedback) admissionGpuProfiler.endGameplay(mainRendered);
      runtimeGpuProfiler?.endFrame();
      gpuComputeBudget?.endFrame();
    }
    stylizedSurface.updateRendererCounters();
    guard.finished = true;
    deferredWork.endFrame();
    spatialOverlay?.update(frameTimestamp);
    if (import.meta.env.DEV) window.__worldVisualQa?.afterFrame(frameTimestamp,frameDelta);
    if (mainRendered) assetStartupTelemetry.markFrame();
    if (profiling) {
      perfQa.mark('render');
      const voxelStatusLive = voxelPrototype.getStatus?.() ?? null;
      perfQa.endFrame({
        streaming: terrainView.getStreamingStatus(),
        voxel: voxelStatusLive
          ? {
            ready: voxelStatusLive.ready,
            rebuilding: voxelStatusLive.rebuilding,
            residentChunkCount: voxelStatusLive.residentChunkCount,
            focusChunk: voxelStatusLive.focusChunk,
          }
          : null,
        originSnap: Boolean(rebase),
        forcePredictiveRefresh,
      });
    } else if (perfQa) {
      perfQa.endFrame();
    }
  };
  const reportFrameError = createFrameErrorReporter();
  const frameRecovery = {
    // beginFrame revealed the pending draws; a throw before hidePending would compile them all on this frame.
    render: () => { drawPreparation.hidePending(); terrainView.render(viewModeController.camera); },
    finish: () => { gpuComputeBudget?.endFrame(); deferredWork.endFrame(); },
    report: reportFrameError,
  };
  terrainView.setAnimationLoop((timestamp) => {
    if (!active) return;
    runGuardedFrame(runWorldFrame, timestamp, frameRecovery);
  });

  let disposed = false;
  const dispose = () => {
    if (disposed) return; disposed = true; active = false;
    terrainView.renderer.onDeviceLost = () => {};
    terrainView.setAnimationLoop(null);
    window.removeEventListener('pagehide', onPageHide); resources.dispose();
    if (window.__editor?.terrainView === terrainView) delete window.__editor;
  };
  const onPageHide = (event) => {
    if (event.persisted) return;
    recovery.dispose(); dispose();
  };
  window.addEventListener('pagehide', onPageHide);
  const runtime = { dispose, capture: () => captureEditorRecoveryState({ controller, editorCamera, playerController,
    viewModeController, proceduralWorkshop, floatingOrigin, exploration }) };
  if (config.exploration.recovery.enabled) terrainView.renderer.onDeviceLost = info => {
    console.warn('Renderer device lost; restoring editor state.', info);
    void recovery.recover(config.renderer.forceWebGL ? 'webgl' : 'auto', terrainView.rendererBackendStatus.mode, info).catch(showStartupError);
  };
  const hudVisibility = new HudVisibilityController({ root: document,
    isBlocked: () => gameplayOverlayController.isWorldInputBlocked()
      || hasCaptureBlockingOverlay(document),
    isReady: () => terrainView.getStreamingStatus().loading === 0 && stylizedSurface.getPreparationStatus().ready,
  });
  resources.own(hudVisibility);
  const hudPresentation = new HudPresentationBindings({visibility:hudVisibility,viewMode:viewModeController,escapeStack,viewport:terrainView.renderer.domElement});
  resources.own(hudPresentation);
  if (import.meta.env.DEV && window.__editor) Object.assign(window.__editor,{hudVisibility,hudPresentation,vegetationResponse:vegetationResponseState,closeFoliage:closeFoliageState});
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('qaVisual') === '1') {
    const visualQa = new WorldVisualQa(window.__editor, { gpuProfiler: admissionGpuProfiler });
    window.__worldVisualQa = visualQa;
    resources.own(visualQa);
    resources.defer(() => { if (window.__worldVisualQa === visualQa) delete window.__worldVisualQa; });
  }
  if (import.meta.env.DEV && window.__editor) Object.assign(window.__editor, { recovery, captureRecoveryState: runtime.capture });
  resources.defer(trackLastSession({ world: startupWorldForUrl(window.location.search), viewModeController,
    playerController, floatingOrigin, walkMode: PLAYER_MODE_WALK, ui }));
  void runStartupLaunch(launch, { ui, postProcessingStore, cameraCutCoordinator, editorCamera, floatingOrigin })
    .catch((error) => ui.showToast(`Startup: ${error.message}`, true));
  return runtime;
}

function showStartupError(error) {
  console.error('Failed to start the Drusniel World editor.', error);
  document.querySelectorAll('.loading-overlay').forEach((element) => element.remove());
  const root = document.querySelector('#app');
  if (!root) return;

  const container = document.createElement('main');
  container.dataset.worldError = '';
  Object.assign(container.style, {
    padding: '24px',
    fontFamily: 'system-ui',
    color: '#f4e6e6',
    background: '#211414',
    minHeight: '100vh',
  });
  const title = document.createElement('h1');
  title.textContent = 'Editor failed to start';
  const message = document.createElement('p');
  message.textContent = error instanceof Error ? error.message : String(error);
  container.append(title, message);
  root.replaceChildren(container);
}

let activeRuntime = null;
const recovery = new RendererRecovery({
  capture: () => activeRuntime.capture(), release: () => activeRuntime?.dispose(),
  restart: async (_backend, state) => { activeRuntime = await startEditor({ ...state, backend: _backend }); },
  onFailure: error => {
    showStartupError(error);
    const documentValue = recovery.lastState?.document;
    if (!documentValue) return;
    const button = document.createElement('button'); button.textContent = 'Download recovered world';
    button.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(documentValue)], { type: 'application/json' }));
      const link = document.createElement('a'); link.href = url; link.download = 'drusniel-recovered-world.json'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    document.querySelector('#app main')?.append(button);
  },
});
// The menu is plain DOM and comes up before any 3D work; a storage failure just skips it.
chooseStartupLaunch()
  .catch((error) => { console.warn('Startup menu unavailable.', error); return null; })
  .then((launch) => startEditor(null, launch))
  .then(runtime => { activeRuntime = runtime; }).catch(showStartupError);
