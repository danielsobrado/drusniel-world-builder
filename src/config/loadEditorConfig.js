import { selectHlodOptions } from '../world-partition/HlodOptions.js';
import enhancementsSource from '../../config/render-enhancements.yaml?compiled';
import { resolveRenderEnhancements } from './RenderEnhancements.js';
import visualRealismSource from '../../config/visual-realism.yaml?compiled';
import { validateVisualRealismConfig } from '../render/realism/validateVisualRealismConfig.js';
import { parseVisualOverrides } from '../render/realism/parseVisualOverrides.js';
import ambientEffectsConfigSource from '../../config/ambient-effects.yaml?compiled';
import azgaarGuidanceConfigSource from '../../config/azgaar-guidance.yaml?compiled';
import biomeLooksConfigSource from '../../config/biome-looks.yaml?compiled';
import collisionConfigSource from '../../config/collision.yaml?compiled';
import culturesConfigSource from '../../config/cultures.yaml?compiled';
import configSource from '../../editor.config.yaml?compiled';
import explorationConfigSource from '../../config/exploration.yaml?compiled';
import labsConfigSource from '../../config/labs.yaml?compiled';
import { resolveLabsConfig } from './LabsConfig.js';
import { placeRockSet } from './RockSets.js';
import mountainProfilesConfigSource from '../../config/mountain-profiles.yaml?compiled';
import { applyMobileStartupProfile } from '../editor/exploration/MobileProfile.js';
import { resolveExplorationConfig } from '../editor/exploration/ExplorationConfig.js';
import terrainMaterialBakeConfigSource from '../../config/terrain-material-bake.yaml?compiled';
import waterConfigSource from '../../config/water-domain.yaml?compiled';
import waterVisualConfigSource from '../../config/water-visual.yaml?compiled';
import weatherEffectsConfigSource from '../../config/weather-effects.yaml?compiled';
import environmentalFieldsConfigSource from '../../config/environmental-fields.yaml?compiled';
import worldScaleConfigSource from '../../config/world-scale.yaml?compiled';
import walkingViewConfigSource from '../../config/walking-view.yaml?compiled';
import wscContactConfigSource from '../../config/wsc-contact.yaml?compiled';
import { registerInteriorLighting } from './InteriorLighting.js';
import lightingProfile from '../../config/interior-lighting.yaml?compiled';
import heldLight from '../../config/held-light.yaml?compiled';
import roomConstruction from '../../config/interior-construction.yaml?compiled';
import roomJoinery from '../../config/qa/marlne-joinery.yaml?compiled';
import roomResidency from '../../config/qa/interior-residency.yaml?compiled';
import roomBounce from '../../config/qa/interior-bounce.yaml?compiled';
import roomMoods from '../../config/interior-moods.yaml?compiled';
import settlementVisualQualitySource from '../../config/settlement-visual-quality.yaml?compiled';
import settlementArchitectureGrammarSource from '../../config/settlement-architecture-grammar.yaml?compiled';
import { registerSettlementVisualQualityConfig } from './SettlementVisualQualityConfig.js';
import { registerArchitectureGrammarConfig } from '../editor/world/settlements/SettlementArchitectureGrammar.js';
import { resolveWeatherEffects } from '../editor/weather/WeatherEffectsConfig.js';
import { resolveEnvironmentalFieldConfig } from '../editor/world/EnvironmentalFieldConfig.js';
import {
  registerWorldSurfaceContactConfig,
  resolveWorldSurfaceContactConfig,
} from '../editor/stylized/worldSurfaceContext/WorldSurfaceContactConfig.js';
import { createCollisionConfig } from '../editor/collision/CollisionConfig.js';
import { registerCollisionConfig } from '../editor/collision/CollisionPlayerBridge.js';
import { createTerrainMaterialBakeConfig } from '../editor/materials/TerrainMaterialBakeConfig.js';
import { resolveBiomeLooks } from '../editor/biomes/BiomeLooks.js';
import { applyBiomeLooks } from '../editor/biomes/applyBiomeLooks.js';
import { resolveSurfaceWetnessConfig } from '../editor/weather/surfaceWetnessConfig.js';
import { registerWetnessField } from '../editor/weather/wetness/wetnessField.js';
import { resolveSnowCoverConfig } from '../editor/weather/storm/SnowCover.js';
import { registerSurfaceCharacter, resolveSurfaceCharacter } from '../editor/stylized/surfaceCharacter/SurfaceCharacterConfig.js';
import { registerSurfaceCoatings, resolveSurfaceCoatings } from '../editor/stylized/surfaceCoatings/SurfaceCoatingConfig.js';
import { registerSnowFieldConfig, resolveSnowFieldConfig } from '../editor/weather/storm/snowField/snowFieldConfig.js';
import { registerSandFieldConfig, resolveSandFieldConfig } from '../editor/weather/storm/snowField/sandFieldConfig.js';
import { resolveAmbientEffectsConfig } from '../editor/stylized/ambient/ambientEffectsConfig.js';
import {
  applyWaterDomainConfig,
  validateWaterDomainConfig,
} from '../editor/water/WaterConfig.js';
import { validateUnderwaterConfig } from '../editor/water/UnderwaterConfig.js';
import {
  applyWaterVisualConfig,
  validateWaterContentConfig,
} from '../editor/water/WaterVisualConfig.js';
import { validateEditorConfig } from './validateEditorConfig.js';
import { applyWorldScaleConfig } from './WorldScaleConfig.js';
import { resolveWalkingView } from './WalkingViewConfig.js';
import { configureCharacterOcclusion } from '../editor/character/CharacterOcclusion.js';
import { validateFarTerrainConfig } from './validateFarTerrainConfig.js';
import { validateImportConfig } from './validateImportConfig.js';
import { validateStylizedLodConfig } from './validateStylizedLodConfig.js';
import { resolveCultureCatalog } from '../sim/config/cultureCatalog.js';
import { resolveMountainProfiles } from '../editor/world/mountains/MountainProfiles.js';
import {
  resolveWorldPartitionConfig,
  validateWorldPartitionConfig,
} from '../world-partition/WorldPartitionConfig.js';

function runtimeSearch() {
  return typeof window === 'undefined' ? '' : window.location.search;
}

function applyRuntimeOverrides(config) {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  const vista = params.get('vista');
  if (config.world?.farTerrain?.vista && (vista === '1' || vista === '0')) {
    config.world.farTerrain.vista.enabled = vista === '1';
  }
  if (params.get('bakeImpostors') === '1' || params.get('forceWebGL') === '1') {
    config.renderer.forceWebGL = true;
  }
  if (config.renderer.gpuOcclusion && params.has('gpuOcclusion')) {
    config.renderer.gpuOcclusion.enabled = params.get('gpuOcclusion') === '1';
  }
  // `?weather=<mode>` opens on that weather (perf A/Bs); the controller turns an unknown mode into off.
  if (params.get('weather')) config.weather = { ...config.weather, mode: params.get('weather') };
  // `?wpPolicy=A|B|C|D|E`, `?wpEnabled=0|1`, `?hlod=0|1`, and `?hlodDomains=settlements,constructions,geology,canopy`
  const wpPolicy = params.get('wpPolicy');
  const wpEnabled = params.get('wpEnabled');
  const selection = params.get('hlodOptions');
  const hlodParam = params.get('hlod');
  const hlodDomainsParam = params.get('hlodDomains');
  if (config.worldPartition && (wpPolicy || wpEnabled !== null || hlodParam !== null || hlodDomainsParam !== null || selection !== null)) {
    let hlod = config.worldPartition.hlod;
    if (hlod) {
      const enabled = hlodParam !== null
        ? (hlodParam !== '0' && hlodParam !== 'false')
        : hlod.enabled;
      const activeDomains = hlodDomainsParam
        ? new Set(hlodDomainsParam.split(',').map(s => s.trim()).filter(Boolean))
        : null;
      hlod = Object.freeze({
        ...hlod,
        enabled,
        options: selectHlodOptions(hlod.options, enabled ? selection : 'none'),
        settlements: Object.freeze({
          ...hlod.settlements,
          enabled: enabled && (activeDomains ? activeDomains.has('settlements') : hlod.settlements.enabled),
        }),
        constructions: Object.freeze({
          ...hlod.constructions,
          enabled: enabled && (activeDomains ? activeDomains.has('constructions') : hlod.constructions.enabled),
        }),
        geology: Object.freeze({
          ...hlod.geology,
          enabled: enabled && (activeDomains ? activeDomains.has('geology') : hlod.geology.enabled),
        }),
        canopy: Object.freeze({
          ...hlod.canopy,
          enabled: enabled && (activeDomains ? activeDomains.has('canopy') : hlod.canopy.enabled),
        }),
      });
    }
    config.worldPartition = Object.freeze({
      ...config.worldPartition,
      ...(wpEnabled !== null ? { enabled: wpEnabled !== '0' } : {}),
      ...(wpPolicy ? { prediction: Object.freeze({ ...config.worldPartition.prediction, policy: wpPolicy }) } : {}),
      ...(hlod ? { hlod } : {}),
    });
  }
}

export function loadEditorConfig() {
  const config = structuredClone(configSource);
  applyWorldScaleConfig(config, structuredClone(worldScaleConfigSource));
  config.simulation ??= {};
  config.simulation.cultureCatalog = resolveCultureCatalog(structuredClone(culturesConfigSource));
  config.stylizedSurface.enhancements = resolveRenderEnhancements(structuredClone(enhancementsSource), runtimeSearch(),
    { mobile: typeof window !== 'undefined' && window.innerWidth < 768 });
  // Resolved against the device once the renderer exists (InfiniteTerrainView.visualProfile).
  config.stylizedSurface.visualRealism = Object.freeze({
    source: validateVisualRealismConfig(structuredClone(visualRealismSource)),
    overrides: parseVisualOverrides(runtimeSearch(), { mobile: typeof window !== 'undefined' && window.innerWidth < 768 }),
  });
  config.stylizedSurface.walkingView = resolveWalkingView(structuredClone(walkingViewConfigSource), runtimeSearch());
  configureCharacterOcclusion(config.stylizedSurface.walkingView.treeHiding);
  config.exploration = resolveExplorationConfig(structuredClone(explorationConfigSource));
  // `=1|0` toggles @drusniel/procedural-npc as config/exploration.yaml says: all of it, those who can be fought, and the places below.
  for (const [flag, key] of [['libraryPeople', 'enabled'], ['libraryFighters', 'fighters'], ['libraryPlaces', 'places']]) {
    const asked = new URLSearchParams(runtimeSearch()).get(flag);
    if (asked === '1' || asked === '0') config.exploration.libraryPeople[key] = asked === '1';
  }
  config.labs = resolveLabsConfig(structuredClone(labsConfigSource), { search: runtimeSearch(), cores: globalThis.navigator?.hardwareConcurrency, derivedCache: config.derivedCache });
  config.stylizedSurface.grownTreeBiomes = config.labs.grownTreeBiomes;
  config.stylizedSurface.meadowFlowerBiomes = config.labs.meadowFlowerBiomes;
  config.weatherEffects = resolveWeatherEffects(structuredClone(weatherEffectsConfigSource));
  config.weatherEffects.snowField = resolveSnowFieldConfig(structuredClone(weatherEffectsConfigSource?.snowField), runtimeSearch());
  registerSnowFieldConfig(config.weatherEffects.snowField);
  config.weatherEffects.sandField = resolveSandFieldConfig(structuredClone(weatherEffectsConfigSource?.sandField), runtimeSearch());
  registerSandFieldConfig(config.weatherEffects.sandField);
  config.stylizedSurface.trees.rootFit = config.exploration.treeRoots;
  config.import.azgaarGuidance = structuredClone(azgaarGuidanceConfigSource);
  const mountainProfiles = structuredClone(mountainProfilesConfigSource);
  const mountainFlag = new URLSearchParams(runtimeSearch()).get('mountainMorphology');
  if (mountainFlag === '0' || mountainFlag === '1') {
    mountainProfiles.regionDefaults.prepareOnImport = mountainFlag === '1';
  }
  config.import.mountainProfiles = resolveMountainProfiles(mountainProfiles);
  // Each biome's look (config/biome-looks.yaml) hands the terrain, grass, trees
  // and air their columns before any of them is resolved.
  const terrainMaterialBakeSource = structuredClone(terrainMaterialBakeConfigSource);
  const biomeSnow = new URLSearchParams(runtimeSearch()).get('biomeSnow') !== '0';
  applyBiomeLooks(config, terrainMaterialBakeSource,
    resolveBiomeLooks(structuredClone(biomeLooksConfigSource)?.biomeLooks, { snow: biomeSnow }));
  config.stylizedSurface.environment = resolveEnvironmentalFieldConfig(
    structuredClone(environmentalFieldsConfigSource),
    runtimeSearch(),
  );
  config.stylizedSurface.materialBake = createTerrainMaterialBakeConfig(terrainMaterialBakeSource);
  config.stylizedSurface.wetness = resolveSurfaceWetnessConfig(config.stylizedSurface.wetness, runtimeSearch());
  registerWetnessField(config.stylizedSurface.wetness.field);
  config.stylizedSurface.snowCover = resolveSnowCoverConfig(config.stylizedSurface.snowCover);
  config.stylizedSurface.surfaceCoatings = resolveSurfaceCoatings(config.stylizedSurface.surfaceCoatings, config.stylizedSurface.wetness);
  registerSurfaceCoatings(config.stylizedSurface.surfaceCoatings);
  config.stylizedSurface.surfaceCharacter = resolveSurfaceCharacter(config.stylizedSurface.surfaceCharacter);
  registerSurfaceCharacter(config.stylizedSurface.surfaceCharacter);
  config.stylizedSurface.worldSurfaceContact = Object.freeze({
    contact: resolveWorldSurfaceContactConfig(structuredClone(wscContactConfigSource)),
  });
  registerWorldSurfaceContactConfig(config.stylizedSurface.worldSurfaceContact.contact);
  const settlementVisualRaw = structuredClone(settlementVisualQualitySource);
  const searchParams = new URLSearchParams(runtimeSearch());
  registerInteriorLighting({ ...lightingProfile, flame: heldLight.volume, ...roomBounce, ...roomMoods,
    detail: { ...roomConstruction, ...roomResidency, timber: roomJoinery.timber } }, searchParams);
  const districtLodParam = searchParams.get('districtLod');
  const hlodOverride = searchParams.get('hlod');
  if (settlementVisualRaw.districtLod) {
    if (districtLodParam === '0' || districtLodParam === 'false' || hlodOverride === '0' || hlodOverride === 'false') {
      settlementVisualRaw.districtLod.enabled = false;
    } else if (districtLodParam === '1' || districtLodParam === 'true') {
      settlementVisualRaw.districtLod.enabled = true;
    }
  }
  const settlementVisual = registerSettlementVisualQualityConfig(settlementVisualRaw);
  config.settlementVisualQuality = settlementVisual.config;
  config.settlementVisualQualityHash = settlementVisual.hash;
  if (config.stylizedSurface?.sky?.godRays?.volumetric?.contactOcclusion) {
    Object.assign(config.stylizedSurface.sky.godRays.volumetric.contactOcclusion, settlementVisual.config.postProcessing.contactOcclusion);
  }
  config.settlementArchitectureGrammar = registerArchitectureGrammarConfig(structuredClone(settlementArchitectureGrammarSource));
  config.stylizedSurface.ambientEffects = resolveAmbientEffectsConfig(
    structuredClone(ambientEffectsConfigSource)?.ambientEffects,
  );
  applyWaterDomainConfig(config, structuredClone(waterConfigSource));
  applyWaterVisualConfig(config, structuredClone(waterVisualConfigSource));
  config.worldPartition = resolveWorldPartitionConfig(config.worldPartition, config.world);
  config.collision = createCollisionConfig(structuredClone(collisionConfigSource), runtimeSearch());
  applyRuntimeOverrides(config);
  applyMobileStartupProfile(config);
  validateEditorConfig(config);
  placeRockSet(config.stylizedSurface, config.labs.wildRocks);
  validateWorldPartitionConfig(config.worldPartition);
  validateFarTerrainConfig(config.world?.farTerrain);
  validateImportConfig(config);
  validateWaterDomainConfig(config);
  validateUnderwaterConfig(config.player.water.underwater);
  validateWaterContentConfig(config);
  validateStylizedLodConfig(config);
  registerCollisionConfig(config.collision);
  return Object.freeze(config);
}
