import { gpuTransferAudit } from '../render/diagnostics/GpuTransferAudit.js';
import { TerrainResidentLayers } from './materials/TerrainResidentLayers.js';
import { frame as frameArchitecture } from '../config/FrameArchitecture.js';
import { pruneRegionalMaterials } from './performance/RegionalMaterialCache.js';
import { DRAW_PRIORITY } from '../render/preparation/DrawPreparationPriority.js';
import { FULL_TERRAIN_FEATURES, terrainSlotRegionalProfile } from './materials/TerrainRegionalFeatures.js';
import * as THREE from 'three/webgpu';
import { installUnusedSamplerPruning } from '../render/UnusedSamplerBindings.js';
import { installSurfaceAnisotropy } from '../render/SurfaceAnisotropyController.js';
import { installEmptyDrawSkip } from '../render/skipEmptyDraws.js';
import { installShaderModuleRelease } from '../render/ShaderModuleRelease.js';
import { installOpaqueShadowColor } from '../render/shadows/OpaqueShadowColor.js';
import { createShaderComplexityProfiler } from '../render/diagnostics/ShaderComplexityProfiler.js';
import { assetStartupTelemetry } from './performance/AssetStartupTelemetry.js';
import { uniform } from 'three/tsl';
import {
  PERF_COUNTER_OCCLUSION_CANDIDATES,
  PERF_COUNTER_OCCLUSION_CULLED_DRAWS,
  PERF_COUNTER_OCCLUSION_OCCLUDERS,
  PERF_COUNTER_OCCLUSION_PREPARE_MS,
  PerfCounters,
} from './performance/qa/PerfCounters.js';
import { createTerrainMaterial } from './terrainMaterial.js';
import { raycastTerrainHeightfield } from './spells/spell_terrain_adapter.js';
import { RestingEye } from './stylized/softBackground.js';
import { StreetAir } from './stylized/air/streetAir.js';
import { createTerrainMediumMaterial } from './materials/TerrainMediumMaterial.js';
import { createTerrainFarMaterial } from './materials/TerrainFarMaterial.js';
import { createTerrainReflectionMaterial } from './materials/TerrainReflectionMaterial.js';
import { terrainRendererProfile } from './materials/TerrainRendererProfile.js';
import { createCoastPatternOrigins } from './stylized/CoastSwashShading.js';
import { CoastalSwashField } from './water/CoastalSwashField.js';
import { waterVisualClock } from './water/WaterVisualClock.js';
import { updateWaterResidentRim } from './stylized/WaterHorizonRim.js';
import { updateFarSea } from './stylized/FarSeaColor.js';
import { createTerrainTransitionPatterns } from './materials/TerrainTransitionNodes.js';
import { resolveBlownStreaks } from './stylized/ambient/BlownStreaks.js';
import { resolveFrost } from './stylized/ambient/FrostShading.js';
import { ValleyFogController } from './stylized/mist/ValleyFogController.js';
import { GroundPatchCache } from './stylized/ambient/GroundPatchCache.js';
import { SettlementSamplingPreparation } from './world/settlements/SettlementSamplingPreparation.js';
import {
  attachTerrainMaterialBakeGpuState,
  createTerrainMaterialBakeGpuState,
  getTerrainMaterialBakeGpuState,
} from './materials/TerrainMaterialBakeGpu.js';
import { TERRAIN_SLOT_KEY, createSlotBakeGpuState } from './materials/TerrainSlotBindings.js';
import { cellCenterToWorld, worldToCell } from './world/WorldCoordinates.js';
import { configureEnvironmentLookBackend } from './environment/EnvironmentLookNodes.js';
import {
  applyPartitionTerrainTargets,
  createTerrainSlotPlan,
  selectTerrainResidentDescriptors,
  writeTerrainChunk,
} from './world/TerrainStreamingPlan.js';
import {
  TERRAIN_COMMIT_BUDGET_MS,
  TERRAIN_MAX_COMMITS_PER_FRAME,
  TERRAIN_MAX_COMMITS_PER_FRAME_IDLE,
  TERRAIN_MOVING_SPEED_EPSILON,
  TerrainCommitQueue,
  commitPriority,
  createTerrainCommitJob,
  terrainPageUploadBytes,
} from './world/TerrainCommitQueue.js';
import {
  createSurfaceMaskConfig,
  enrichPageRenderPixels,
  getSurfaceMaskChunkRadius,
} from './world/ChunkRenderPixels.js';
import { TileDistanceField } from './stylized/forest/TileDistanceField.js';
import {
  StylizedGodRaysPostProcess,
  directionFromAngles,
} from './stylized/StylizedGodRaysPostProcess.js';
import { patchViewportFramebufferSources } from '../render/patchViewportFramebufferSources.js';
import { raiseDeviceLimits } from '../render/deviceLimits.js';
import { inspectRendererCapabilities } from '../render/RendererCapabilities.js';
import { GpuOcclusion } from '../render/occlusion/GpuOcclusion.js';
import { resolveCinematicFinish } from './stylized/cinematicFinish.js';
import { FOREST_FLOOR_SIZE } from './stylized/forestFloorTexture.js';
import { SURFACE_MASK_TEXTURE_PAD, markPaddedSurfaceMask, padSurfaceMaskByClamping } from './world/SurfaceMaskTexture.js';
import { createTerrainOccluderGeometry } from './world/terrainOccluderProxy.js';
import { createSlotGeometry, fitSlotBounds } from './world/TerrainSlotBounds.js';
import { StreamingMetrics } from '../world-partition/StreamingMetrics.js';
import { PRIORITY_TIER } from '../world-partition/CellPriority.js';
import { partitionCellKey } from '../world-partition/CellRecord.js';
import { resolveTerrainVisualProfile } from '../render/realism/resolveTerrainVisualProfile.js';

// Water refraction / transmission sample viewport colour+depth via
// ViewportTextureNode, which clones FramebufferTexture/DepthTexture per render
// target while sharing Source. Detach those Sources before the first renderer
// is constructed so resize cannot skip GPU realloc on the second target.
patchViewportFramebufferSources();

const PICK_ITERATIONS = 6;
const _resizeSize = /* @__PURE__ */ new THREE.Vector2();
const PREVIEW_HEIGHT_OFFSET = 0.08;
const TERRAIN_REQUEST_RETRY_DELAY_MS = 1000;

export function inspectRendererBackend(renderer) {
  const backend = renderer?.backend;
  const webgpu = Boolean(backend?.isWebGPUBackend);
  const webgl = Boolean(backend?.isWebGLBackend);
  return Object.freeze({
    mode: webgpu ? 'webgpu' : webgl ? 'webgl' : 'unknown',
    webgpu,
    webgl,
  });
}

/**
 * Riparian distance source for the forest habitat field. `rangeMeters` bounds the
 * halo the chamfer pass has to cover, so it must be at least the widest water
 * range any biome profile tests; beyond it, distance reads as Infinity, which
 * every profile treats as "no water nearby".
 */
function createWaterDistanceField(terrainView, stylizedConfig) {
  const rangeMeters = Number(stylizedConfig?.trees?.habitat?.waterRangeMeters) || 0;
  if (rangeMeters <= 0) return null;
  const tileSize = terrainView.worldStore.tileSize;
  return new TileDistanceField({
    tileAt: (cellX, cellZ) => terrainView.tileMap.get(cellX, cellZ),
    tileSize,
    chunkSize: terrainView.worldStore.chunkSize,
    targetTileId: stylizedConfig?.water?.tileId ?? 0,
    maxCells: Math.ceil(rangeMeters / tileSize),
    label: 'water',
    preparedProvider: (x, z) => terrainView.preparedPlacement?.field('water', x, z),
    maxCachedChunks: 169,
    revisionProvider: () => terrainView.worldStore.revision,
  });
}

/**
 * One terrain material for every slot (see TerrainSlotBindings): built from
 * the first slot's data, which fixes the texture formats, then shared.
 */
function createSharedTerrainMaterialSource({
  worldStore,
  stylizedConfig,
  sunDirection = null,
  valleyFog = null,
}) {
  const materials = new Map();
  const idle = new Map();
  // Resolved once, from the ambient layer's block, and handed to the material as
  // resolved settings: a bad shape key is already an error at config load (see
  // validateStylizedLodConfig), so this cannot fail for a caller that got here.
  // With no ambient block at all — a capture or budget harness — the material
  // keeps its plain shading rather than adding terms keyed on fields it lacks.
  const ambient = stylizedConfig?.ambientEffects;
  const surfaceEffects = {
    blownStreaks: ambient ? resolveBlownStreaks(ambient) : null,
    frost: ambient ? resolveFrost(ambient) : null,
    ambientEffects: ambient ?? null,
    valleyFog: valleyFog?.enabled
      ? { settings: valleyFog.settings, patch: valleyFog.patch, uniforms: valleyFog.uniforms, quality: valleyFog.quality }
      : null,
  };
  const get = (slotData, bakeGpuState, waterFeatures = true, features = FULL_TERRAIN_FEATURES) => {
    const key = `${Number(waterFeatures)}:${features}`;
    if (materials.has(key)) return materials.get(key);
    const material = createTerrainMaterial({
      ...slotData,
      chunkWorldSize: worldStore.chunkSize * worldStore.tileSize,
      width: worldStore.chunkSize,
      height: worldStore.chunkSize,
      stylizedConfig,
      bakeGpuState,
      surfaceEffects,
      sunDirection,
      waterFeatures,
      regionalFeatures: features,
    });
    material.userData.regionalTerrainFeatures = features;
    materials.set(key, material);
    return material;
  };
  let reflectionMaterial = null;
  let mediumMaterial = null;
  let farMaterial = null;
  get.reflection = (slotData, bakeGpuState) => {
    if (!reflectionMaterial && slotData) {
      reflectionMaterial = createTerrainReflectionMaterial({
        tileTexture: slotData.tileTexture,
        heightTexture: slotData.heightTexture,
        bakeGpuState: createSlotBakeGpuState(bakeGpuState),
      });
    }
    return reflectionMaterial;
  };
  get.medium = (slotData, bakeGpuState) => {
    if (!mediumMaterial && slotData) {
      mediumMaterial = createTerrainMediumMaterial({
        tileTexture: slotData.tileTexture,
        heightTexture: slotData.heightTexture,
        forestFloorTexture: slotData.forestFloorTexture,
        bakeGpuState: createSlotBakeGpuState(bakeGpuState),
        stylizedConfig,
        surfaceEffects,
      });
    }
    return mediumMaterial;
  };
  let layeredFar = null;
  get.far = (slotData, bakeGpuState, layers = null) => {
    if (layers) {
      layeredFar ??= createTerrainFarMaterial({
        layers, tileTexture: slotData.tileTexture, heightTexture: slotData.heightTexture,
        forestFloorTexture: slotData.forestFloorTexture,
        bakeGpuState: createSlotBakeGpuState(bakeGpuState), stylizedConfig, surfaceEffects,
      });
      layeredFar.userData.residentTerrainLayers = true;
      return layeredFar;
    }
    if (!farMaterial && slotData) {
      farMaterial = createTerrainFarMaterial({
        tileTexture: slotData.tileTexture,
        heightTexture: slotData.heightTexture,
        forestFloorTexture: slotData.forestFloorTexture,
        bakeGpuState: createSlotBakeGpuState(bakeGpuState),
        stylizedConfig,
        surfaceEffects,
      });
    }
    return farMaterial;
  };
  get.retireIdle = (active, now, idleMs, limit) => pruneRegionalMaterials(materials, idle, active, now, idleMs, limit);
  get.dispose = () => {
    for (const material of materials.values()) material.dispose();
    materials.clear();
    reflectionMaterial?.dispose();
    reflectionMaterial = null;
    mediumMaterial?.dispose();
    mediumMaterial = null;
    layeredFar?.dispose();
    layeredFar = null;
    farMaterial?.dispose();
    farMaterial = null;
  };
  return get;
}

function createSlot({ slotIndex, scene, geometry, worldStore, stylizedConfig, sharedMaterial }) {
  const chunkSize = worldStore.chunkSize;
  const texturePixels = new Uint8Array(chunkSize * chunkSize * 4);
  const surfaceMaskPixels = new Uint8Array(chunkSize * chunkSize * 4);
  const heightPixels = new Float32Array((chunkSize + 1) * (chunkSize + 1));
  // Two channels: R is the forest canopy's shading of the ground, G the contact
  // shade under trunks and boulders. One texture, because the ground reads both in
  // the same fetch (forestFloorTexture.js).
  const forestFloorSize = FOREST_FLOOR_SIZE;
  const forestFloorPixels = new Uint8Array(forestFloorSize * forestFloorSize * 4);
  for (let i = 3; i < forestFloorPixels.length; i += 4) forestFloorPixels[i] = 255;
  const tileTexture = new THREE.DataTexture(
    texturePixels,
    chunkSize,
    chunkSize,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  tileTexture.magFilter = THREE.NearestFilter;
  tileTexture.minFilter = THREE.NearestFilter;
  tileTexture.generateMipmaps = false;
  tileTexture.colorSpace = THREE.SRGBColorSpace;

  // The GPU's copy carries a border cell from each neighbour (SurfaceMaskTexture.js).
  const surfaceMaskTextureSize = chunkSize + SURFACE_MASK_TEXTURE_PAD * 2;
  const surfaceMaskTexturePixels = new Uint8Array(surfaceMaskTextureSize * surfaceMaskTextureSize * 4);
  const surfaceMaskTexture = markPaddedSurfaceMask(new THREE.DataTexture(
    surfaceMaskTexturePixels,
    surfaceMaskTextureSize,
    surfaceMaskTextureSize,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  ));
  surfaceMaskTexture.magFilter = THREE.LinearFilter;
  surfaceMaskTexture.minFilter = THREE.LinearFilter;
  surfaceMaskTexture.generateMipmaps = false;
  surfaceMaskTexture.colorSpace = THREE.NoColorSpace;

  const heightTexture = new THREE.DataTexture(
    heightPixels,
    chunkSize + 1,
    chunkSize + 1,
    THREE.RedFormat,
    THREE.FloatType,
  );
  heightTexture.magFilter = THREE.NearestFilter;
  heightTexture.minFilter = THREE.NearestFilter;
  heightTexture.generateMipmaps = false;
  heightTexture.unpackAlignment = 1;

  const forestFloorTexture = new THREE.DataTexture(
    forestFloorPixels,
    forestFloorSize,
    forestFloorSize,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  forestFloorTexture.magFilter = THREE.LinearFilter;
  forestFloorTexture.minFilter = THREE.LinearFilter;
  forestFloorTexture.generateMipmaps = false;
  forestFloorTexture.colorSpace = THREE.NoColorSpace;
  forestFloorTexture.needsUpdate = true;

  const chunkCenter = uniform(new THREE.Vector2());
  const coastPatterns = createCoastPatternOrigins();
  const transitionPatterns = createTerrainTransitionPatterns(stylizedConfig.materialBake?.families?.features);
  const slotData = {
    slotIndex,
    tileTexture,
    heightTexture,
    surfaceMaskTexture,
    forestFloorTexture,
    chunkCenter,
    coastPatterns,
    transitionPatterns,
  };
  const bakeGpuState = createTerrainMaterialBakeGpuState(stylizedConfig.materialBake);
  const material = sharedMaterial.far
    ? sharedMaterial.far(slotData, bakeGpuState)
    : sharedMaterial(slotData, bakeGpuState, true);
  // Own bounds over the shared buffers: the height is applied in the shader.
  const mesh = new THREE.Mesh(createSlotGeometry(geometry), material);
  // What the shared material draws for this slot, and its own bake.
  mesh.userData[TERRAIN_SLOT_KEY] = slotData;
  attachTerrainMaterialBakeGpuState(mesh, bakeGpuState);
  mesh.rotation.x = -Math.PI / 2;
  mesh.visible = false;
  mesh.name = `terrain-slot-${slotIndex}`;
  scene.add(mesh);

  return {
    slotIndex,
    key: null,
    descriptor: null,
    page: null,
    lastUsed: 0,
    token: 0,
    loading: false,
    retryAt: null,
    pageRevision: -1,
    texturePixels,
    surfaceMaskPixels,
    surfaceMaskTexturePixels,
    heightPixels,
    forestFloorPixels,
    forestFloorSize,
    tileTexture,
    surfaceMaskTexture,
    heightTexture,
    forestFloorTexture,
    forestFloorKey: null,
    chunkCenter,
    coastPatterns,
    transitionPatterns,
    material,
    mesh,
  };
}

export class InfiniteTerrainView {
  constructor({
    container,
    tileMap,
    heightField,
    worldStore,
    floatingOrigin,
    streamingConfig,
    rendererConfig,
    stylizedConfig,
    postProcessingController = null,
  }) {
    stylizedConfig = terrainRendererProfile(stylizedConfig, rendererConfig);
    this.container = container;
    this.tileMap = tileMap;
    this.heightField = heightField;
    this.worldStore = worldStore;
    this.floatingOrigin = floatingOrigin;
    this.streamingConfig = streamingConfig;
    this.rendererConfig = rendererConfig;
    this.stylizedConfig = stylizedConfig;
    this.postProcessing = postProcessingController;
    this.rendererBackendStatus = Object.freeze({
      mode: 'uninitialized',
      webgpu: false,
      webgl: false,
    });
    this.surfaceMaskConfig = createSurfaceMaskConfig(stylizedConfig, { tileSize: worldStore.tileSize });
    this.chunkSize = worldStore.chunkSize;
    this.surfaceMaskChunkRadius = getSurfaceMaskChunkRadius(
      this.surfaceMaskConfig.blendCells,
      this.chunkSize,
      worldStore.tileSize,
      this.surfaceMaskConfig.environment,
    );
    this.chunkWorldSize = this.chunkSize * worldStore.tileSize;
    this.waterDistanceField = createWaterDistanceField(this, stylizedConfig);
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pickPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.pickPoint = new THREE.Vector3();
    this.lastFocus = null;
    this.lastFocusTimestamp = null;
    this.focusChunkKey = null;
    this.predictedChunk = { chunkX: 0, chunkZ: 0 };
    this.streamingChunkState = new Float64Array(4);
    this.streamingChunkState.fill(Number.POSITIVE_INFINITY);
    this.clock = 0;
    this.coastalSwash = null;
    this.contentRevision = 0;
    this.nextRetryAt = Number.POSITIVE_INFINITY;
    this.disposed = false;
    this.focusChunk = { chunkX: 0, chunkZ: 0 };
    this.focusVelocity = { x: 0, z: 0 };
    this.maxCommitsPerFrameMoving = streamingConfig.maxCommitsPerFrame
      ?? TERRAIN_MAX_COMMITS_PER_FRAME;
    this.maxCommitsPerFrameIdle = Math.max(
      this.maxCommitsPerFrameMoving,
      streamingConfig.maxCommitsPerFrameIdle ?? TERRAIN_MAX_COMMITS_PER_FRAME_IDLE,
    );
    this.commitQueue = new TerrainCommitQueue({
      maxCommitsPerFrame: this.maxCommitsPerFrameMoving,
      commitBudgetMs: streamingConfig.commitBudgetMs ?? TERRAIN_COMMIT_BUDGET_MS,
    });
    this.pendingFetches = new Set();
    this.streamingListeners = new Set();
    this.streamingMetrics = new StreamingMetrics();
    this.worldPartition = null;

    // Ask for the discrete GPU explicitly. Without this the browser is free to
    // place the world view on integrated graphics on hybrid machines, which
    // costs an order of magnitude of frame rate for identical scene content.
    // The workshop preview renderer already requests high-performance.
    // Filled from the adapter just before `init()` requests the device (deviceLimits.js).
    this.requiredLimits = {};
    this.transferAudit = gpuTransferAudit();
    this.renderer = new THREE.WebGPURenderer({
      antialias: rendererConfig.antialias,
      forceWebGL: rendererConfig.forceWebGL,
      powerPreference: rendererConfig.powerPreference ?? 'high-performance',
      requiredLimits: this.requiredLimits,
    });
    this.samplerPruning = installUnusedSamplerPruning(this.renderer);
    this.emptyDrawSkip = installEmptyDrawSkip(this.renderer);
    installOpaqueShadowColor(this.renderer);
    this.surfaceAnisotropy = installSurfaceAnisotropy(this.renderer, stylizedConfig.enhancements?.surfaceAnisotropy);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, rendererConfig.maxPixelRatio));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Match the workshop preview renderer. Until 2026-07-25 the world used no
    // tone mapping at all while buildings were authored under ACES at 1.12
    // exposure, so a bake never looked the way it did in the workshop and bright
    // greens and limewash clipped on placement.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = rendererConfig.toneMappingExposure ?? 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.setAttribute('aria-label', 'Drusniel World infinite world editor viewport');
    container.append(this.renderer.domElement);
    // Size the drawing buffer here rather than waiting for the bootstrap's
    // ResizeObserver. Until that observer is installed the canvas keeps the
    // 300x150 HTML default, and early GPU allocations pin that size. Combined
    // with ViewportTextureNode's per-target clones (mitigated by
    // patchViewportFramebufferSources), a late first resize used to leave
    // stale framebuffer copies and WebGPU CopyTextureToTexture validation errors.
    this.resize(container.clientWidth, container.clientHeight);

    this.scene = new THREE.Scene();
    // The scene itself has no transform. Avoid forcing every static descendant
    // to recompute its world matrix in each nested render pass.
    this.scene.updateMatrix();
    this.scene.matrixAutoUpdate = false;
    this.scene.background = new THREE.Color('#0a100c');
    const skyConfig = stylizedConfig?.sky;
    const softBackground = stylizedConfig?.walkingView?.softBackground ?? null;
    /** What the walking view keeps sharp; the frame loop moves it. */
    this.restingEye = softBackground ? new RestingEye(softBackground, (camera, reach) => this.groundAhead(camera, reach)) : null;
    const streetAir = stylizedConfig?.walkingView?.streetAir ?? null;
    /** Lamplight and ground mist of the walking view's evenings; the frame loop moves it. */
    this.streetAir = streetAir ? new StreetAir(streetAir) : null;
    this.godRays = new StylizedGodRaysPostProcess({
      renderer: this.renderer,
      scene: this.scene,
      config: skyConfig?.godRays,
      sunDirection: directionFromAngles(
        skyConfig?.sunElevation ?? 10,
        skyConfig?.sunAzimuth ?? 258,
      ),
      sunColor: skyConfig?.sunColor ?? '#ffffff',
      finish: resolveCinematicFinish(stylizedConfig?.cinematicFinish),
      atmosphericBudget: stylizedConfig.enhancements?.atmosphericPassAdmission ? stylizedConfig.enhancements.atmosphericPassBudget : null,
      softBackground: softBackground && { settings: softBackground, focus: this.restingEye.uniforms },
      streetAir: this.streetAir && { settings: streetAir, air: this.streetAir.uniforms },
    });
    this.geometry = new THREE.PlaneGeometry(
      this.chunkWorldSize,
      this.chunkWorldSize,
      this.chunkSize,
      this.chunkSize,
    );
    // The valley mist's height patch and uniforms, built here because one terrain
    // material is shared by every slot and has to hold them from construction. The
    // surface view (or main) drives it once a frame — see updateValleyFog.
    this.groundPatchCache = new URLSearchParams(window.location.search).get('sharedGroundPatches') === '1'
      ? new GroundPatchCache() : null;
    this.valleyFogSampling = new SettlementSamplingPreparation(worldStore);
    this.valleyFog = new ValleyFogController({
      patchCache: this.groundPatchCache,
      getHeight: (x, z) => this.getCanonicalHeight(x, z),
      prepareBounds: (bounds, shouldYield) => this.valleyFogSampling.prepare({
        minX: bounds.minX / worldStore.tileSize, maxX: bounds.maxX / worldStore.tileSize,
        minZ: -bounds.maxZ / worldStore.tileSize, maxZ: -bounds.minZ / worldStore.tileSize,
      }, shouldYield),
      getRevision: () => `${worldStore.baseTerrainRevision}:${worldStore.revision}`,
      config: skyConfig?.valleyFog,
      quality: skyConfig?.valleyFog?.quality,
      fragmentBudget: stylizedConfig.enhancements?.environmentalFragmentAdmission ? stylizedConfig.enhancements.environmentalFragmentBudget : null,
    });
    this.slots = [];
    this.progressiveStartupTerrain = false;

    this.preview = new THREE.Mesh(
      new THREE.PlaneGeometry(worldStore.tileSize, worldStore.tileSize),
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.preview.rotation.x = -Math.PI / 2;
    this.preview.visible = false;
    this.scene.add(this.preview);

    this.unsubscribeWorld = worldStore.subscribe((change) => this.onWorldChange(change));
  }

  async initialize({ deferInitialTerrain = false, progressiveStartupTerrain = false } = {}) {
    if (!this.rendererConfig.forceWebGL) {
      await raiseDeviceLimits(this.requiredLimits, {
        powerPreference: this.rendererConfig.powerPreference ?? 'high-performance',
      });
    }
    await assetStartupTelemetry.trace.measure('terrain.rendererInit', () => this.renderer.init());
    this.shaderModuleRelease = installShaderModuleRelease(this.renderer);
    this.rendererBackendStatus = inspectRendererBackend(this.renderer);
    const search = typeof window !== 'undefined' ? new URLSearchParams(window.location?.search ?? '') : null;
    this.progressiveStartupTerrain = Boolean(
      progressiveStartupTerrain
      && this.rendererBackendStatus.webgpu
      && search?.get('progressiveStartupTerrain') !== '0',
    );
    if (this.rendererBackendStatus.webgpu && search) {
      if (search.get('shaderProfile') === '1' || search.get('profile') === '1') {
        this.shaderProfiler = createShaderComplexityProfiler();
        this.shaderProfiler.attach(this.renderer.backend?.device);
        window.__shaderProfiler = this.shaderProfiler;
      }
    }
    this.rendererCapabilities = inspectRendererCapabilities(this.renderer, { forceWebGL: this.rendererConfig.forceWebGL });
    // Material graphs must follow the actual backend when device creation falls back.
    this.stylizedConfig = terrainRendererProfile(this.stylizedConfig, { forceWebGL: this.rendererBackendStatus.webgl });
    configureEnvironmentLookBackend(this, this.rendererBackendStatus.webgpu);
    this.visualProfile = resolveTerrainVisualProfile(this.stylizedConfig, this.rendererCapabilities);
    const sharedMaterial = createSharedTerrainMaterialSource({
      worldStore: this.worldStore,
      stylizedConfig: this.stylizedConfig,
      sunDirection: this.godRays.sunDirection,
      valleyFog: this.valleyFog,
    });
    this.sharedTerrainMaterial = sharedMaterial;
    this.slots = Array.from({ length: this.streamingConfig.maxResidentChunks }, (_, slotIndex) => createSlot({
      slotIndex,
      scene: this.scene,
      geometry: this.geometry,
      worldStore: this.worldStore,
      stylizedConfig: this.stylizedConfig,
      sharedMaterial,
    }));
    PerfCounters.set('rendererWebGPUBackend', this.rendererBackendStatus.webgpu ? 1 : 0);
    PerfCounters.set('rendererWebGLBackend', this.rendererBackendStatus.webgl ? 1 : 0);
    this.coastalSwash = new CoastalSwashField({
      renderer: this.renderer,
      terrainView: this,
      coastConfig: this.stylizedConfig.water?.coast,
      seaSurfConfig: this.stylizedConfig.water?.sea?.enabled ? this.stylizedConfig.water.sea.surf : null,
      qualityTier: this.stylizedConfig.water?.qualityTier,
    });
    // Hi-Z occlusion culling, after `init()` so the backend it gates on exists. It
    // disables itself on anything but the WebGPU backend (GpuOcclusion#init), so it is
    // built whenever the config asks for it and costs nothing where it cannot run.
    const occlusionSettings = this.rendererConfig.gpuOcclusion;
    this.occlusion = occlusionSettings?.enabled
      ? new GpuOcclusion(
        { renderer: this.renderer, scene: this.scene, camera: null },
        { ...occlusionSettings, depthOnlyTarget: this.stylizedConfig.enhancements?.r187?.depthOnlyOcclusion,
          renderLayerIsolation: this.stylizedConfig.enhancements?.renderLayerIsolation === true },
      )
      : null;
    if (!this.rendererBackendStatus.webgpu && !this.rendererConfig.forceWebGL) {
      console.warn(
        `WebGPU backend unavailable; using ${this.rendererBackendStatus.mode} fallback. `
        + 'GPU compute vegetation and voxel paths will use their documented fallbacks.',
      );
    }
    if (!deferInitialTerrain) await this.prepareInitialTerrain({ x: 0, z: 0 });
  }

  async prepareInitialTerrain(focus) {
    await assetStartupTelemetry.trace.measure('terrain.streaming', () => this.updateStreaming(focus, 0, true));
    await assetStartupTelemetry.trace.measure('terrain.uploads', () => this.drainSpawnRingUploads(1));
  }

  getRendererBackendStatus() {
    return this.rendererBackendStatus;
  }

  setAnimationLoop(callback) {
    this.renderer.setAnimationLoop(callback);
  }

  resize(width, height) {
    const nextWidth = Math.max(1, width);
    const nextHeight = Math.max(1, height);
    this.viewportHeight = nextHeight;
    this.renderer.setSize(nextWidth, nextHeight, false);
    // Drive post targets from the renderer sizes that setSize just committed so
    // CSS/DPR flooring cannot drift between the drawing buffer and history/RTT.
    const size = this.renderer.getSize(_resizeSize);
    this.postProcessing?.resize(size.x, size.y);
  }

  setPostProcessingController(controller) {
    this.postProcessing = controller;
  }

  subscribeStreaming(listener) {
    this.streamingListeners.add(listener);
    return () => this.streamingListeners.delete(listener);
  }

  emitStreaming(event) {
    for (const listener of this.streamingListeners) {
      try {
        listener(event);
      } catch (error) {
        console.error('Terrain streaming listener failed.', error);
      }
    }
  }

  /**
   * Drive the valley mist for this frame: rebuild its camera-local height patch if
   * the camera moved past its middle, and hand it the sky's live sun and fog
   * colours and the region weight that fades the mist out where there are no
   * gorges. A no-op without the config, so worlds that do not want it pay nothing.
   */
  updateValleyFog({ focus, origin, timeSeconds, weight, sunDirection, sunColor, fogColor, budget, pressured = false } = {}) {
    if (!focus || !origin) return;
    this.valleyFog?.update(focus, origin, { timeSeconds, weight, sunDirection, sunColor, fogColor, budget, pressured });
  }

  /**
   * The page's hills as the slot's occluder for the Hi-Z pass: the drawn surface is
   * a flat grid displaced in its shader, so the host supplies the depth proxy and
   * opts the slot in. The slot is also a cull candidate — its fitted bounds cover
   * the page's heights, plus the headroom the material adds.
   */
  attachOccluderProxy(slot, page) {
    const userData = slot.mesh.userData;
    userData.occlusionGeometry?.dispose();
    userData.occlusionGeometry = null;
    if (!this.rendererConfig.gpuOcclusion?.enabled) return;
    userData.occlusionGeometry = createTerrainOccluderGeometry({
      heights: page.heights,
      chunkSize: this.worldStore.chunkSize,
      tileSize: this.worldStore.tileSize,
    });
    userData.occlusionOccluder = true;
    userData.occlusionUpright = true;
    userData.occlusionPadding = 2;
  }

  /** Metres to the ground in the middle of a view, or null within `reach`. */
  groundAhead(camera, reach) {
    this.viewRay ??= new THREE.Ray();
    camera.getWorldPosition(this.viewRay.origin);
    camera.getWorldDirection(this.viewRay.direction);
    return raycastTerrainHeightfield(this, this.viewRay, reach)?.distance ?? null;
  }

  render(camera) {
    this.finishApplications = 0;
    this.activeRenderPath = 'direct';
    const budget = this.interiorCells?.budget;
    this.coastalSwash?.update(camera, waterVisualClock.value);
    updateWaterResidentRim({ focusChunk: this.focusChunk, chunkSize: this.chunkSize, tileSize: this.worldStore.tileSize,
      loadRadius: this.streamingConfig.loadRadius, floatingOrigin: this.floatingOrigin, fogColor: this.scene?.fog?.color });
    updateFarSea({ present: this.macroFarTerrain?.mesh?.visible, fog: this.scene?.fog });
    try {
      this.beforeMainRender?.(camera);
      // With GPU occlusion on, `draw` runs without the renderer's scene-matrix walk
      // (GpuOcclusion#collect already did it this frame). Move or add scene objects
      // in beforeMainRender, never inside `draw`, or they render a frame late.
      const draw = () => {
        if (
          !budget?.active && this.godRays.enabled
          && ['volumetric', 'cinematic'].includes(this.godRays.technique)
          && this.godRays.render(camera)
        ) {
          this.activeRenderPath = `${this.godRays.technique}-god-rays`;
          this.finishApplications = this.godRays.technique === 'cinematic' ? 1 : 0;
          return;
        }
        if (this.postProcessing?.render(camera)) { this.activeRenderPath = 'post-processing'; return; }
        if (budget?.active || !this.godRays.render(camera)) {
          this.renderer.render(this.scene, camera);
        }
      };
      if (!this.occlusion) {
        draw();
        this.afterMainRender?.(camera);
        return;
      }
      // Hi-Z prepare runs immediately before the frame's draw, and its indirect-record
      // bridge stays installed across it. The bridge is geometry-keyed — only a draw
      // whose geometry has no indirect record of its own is redirected — so the post
      // passes inside the same pipeline call are untouched, and this project's
      // compute-compacted impostor and voxel draws are never candidates.
      this.occlusion.world.camera = camera;
      this.occlusion.prepare();
      this.occlusion.render(draw);
      this.afterMainRender?.(camera);
    } catch (error) {
      this.mainRenderFailed?.();
      throw error;
    } finally {
      budget?.end();
    }
    const stats = this.occlusion.stats;
    PerfCounters.set(PERF_COUNTER_OCCLUSION_CANDIDATES, stats.candidates);
    PerfCounters.set(PERF_COUNTER_OCCLUSION_OCCLUDERS, stats.occluders);
    PerfCounters.set(PERF_COUNTER_OCCLUSION_CULLED_DRAWS, stats.culledDraws);
    PerfCounters.set(PERF_COUNTER_OCCLUSION_PREPARE_MS, this.occlusion.lastPrepareMs);
    // Accumulated, so a report divides by the prepare count rather than trusting one frame.
    PerfCounters.inc('gpuOcclusionPrepares');
    PerfCounters.inc('gpuOcclusionPrepareCpuMs', this.occlusion.lastPrepareMs);
    PerfCounters.inc('gpuOcclusionCollectCpuMs', stats.collectMs);
    PerfCounters.inc('gpuOcclusionDispatchCpuMs', stats.dispatchMs);
  }

  /**
   * Must choose its path exactly as `draw` in `render` does. God rays refuse the
   * editor's orthographic camera, so stopping there prepares nothing it draws.
   */
  prewarmPostProcessing(camera) {
    if (
      this.godRays.enabled
      && ['volumetric', 'cinematic'].includes(this.godRays.technique)
      && this.godRays.prewarm(camera)
    ) return true;
    if (this.postProcessing?.warmup(camera)) return true;
    if (!this.godRays.prewarm(camera)) this.renderer.render(this.scene, camera);
    return true;
  }

  getStreamingStatus() {
    return Object.freeze({
      resident: this.slots.filter((slot) => slot.key && slot.mesh.visible).length,
      loading: this.slots.filter((slot) => slot.loading).length,
      pendingCommits: this.commitQueue.size,
      maxQueuedCommitAgeMs: this.commitQueue.oldestQueuedAgeMs(),
      preparationGeneration: this.preparationGeneration ?? 0,
      capacity: this.slots.length,
      focusChunk: this.focusChunkKey,
      unavailableReason: this.worldStore.chunkWorker?.unavailableReason ?? null,
      cache: this.worldStore.getStats(),
      origin: this.floatingOrigin.getState(),
      metrics: this.streamingMetrics?.getSnapshot?.() ?? null,
      worldPartition: this.worldPartition?.getStatus?.() ?? null,
    });
  }

  beginExitRing(generation) {
    this.exitRing = generation;
  }

  endExitRing(generation) {
    if (this.exitRing !== generation) return;
    this.exitRing = null;
    this.streamingChunkState?.fill(Infinity);
  }

  cutToCanonical({ x, z }, timestamp = performance.now()) {
    if (![x, z, timestamp].every(Number.isFinite)) throw new Error('Camera cut coordinates and timestamp must be finite.');
    this.preparationGeneration = (this.preparationGeneration ?? 0) + 1;
    this.lastFocus = { x, z };
    this.lastFocusTimestamp = timestamp;
    this.focusVelocity.x = 0;
    this.focusVelocity.z = 0;
    this.streamingChunkState?.fill(Number.POSITIVE_INFINITY);
    this.updateStreamingFrame({ x, z }, timestamp, true, { partitionDesired: null });
  }

  async updateStreaming(focusWorld, timestamp = performance.now(), force = false) {
    this.updateStreamingFrame(focusWorld, timestamp, force);
  }

  updateStreamingFrame(focusWorld, timestamp = performance.now(), force = false, {
    velocity = null,
    partitionDesired = undefined,
  } = {}) {
    if (this.disposed) return;
    velocity ??= this.calculateVelocity(focusWorld, timestamp);
    this.focusVelocity = velocity;

    // The resident set is a pure function of the current + predicted chunk.
    // Compute both cheaply and skip the expensive descriptor rebuild when
    // neither changed, so steady-state frames don't churn Maps/sorts.
    const tileSize = this.worldStore.tileSize;
    const prefetchPaused = typeof this.streamingBackpressure === 'function'
      ? Boolean(this.streamingBackpressure())
      : Boolean(this.streamingBackpressure?.active);
    const partition = this.worldPartition?.config?.enabled ? this.worldPartition : null;
    // Partition prediction owns speculative terrain targets; retain local horizon coverage.
    const ring = this.exitRing != null;
    const prefetchSeconds = ring || prefetchPaused || partition ? 0 : this.streamingConfig.prefetchSeconds;
    const currentChunk = writeTerrainChunk(
      focusWorld.x,
      focusWorld.z,
      tileSize,
      this.chunkSize,
      this.focusChunk,
    );
    const predictedChunk = writeTerrainChunk(
      focusWorld.x + velocity.x * prefetchSeconds,
      focusWorld.z + velocity.z * prefetchSeconds,
      tileSize,
      this.chunkSize,
      this.predictedChunk ??= { chunkX: 0, chunkZ: 0 },
    );
    const desired = partition
      ? (partitionDesired === undefined ? partition.lastDesired : partitionDesired) : null;
    const focusCandidate = desired?.byKey.get(partitionCellKey(currentChunk.chunkX, currentChunk.chunkZ));
    // Camera cuts and startup may run before the partition has evaluated the new focus.
    const partitionTargets = !ring && !prefetchPaused && focusCandidate?.tier === PRIORITY_TIER.CRITICAL
      ? desired.candidates : null;
    const partitionTargetsChanged = this.lastPartitionTerrainTargets !== partitionTargets;
    if (!this.streamingChunkState) {
      this.streamingChunkState = new Float64Array(4);
      this.streamingChunkState.fill(Number.POSITIVE_INFINITY);
    }
    const chunkState = this.streamingChunkState;
    const changed = currentChunk.chunkX !== chunkState[0]
      || currentChunk.chunkZ !== chunkState[1]
      || predictedChunk.chunkX !== chunkState[2]
      || predictedChunk.chunkZ !== chunkState[3];

    if (!force && !changed && !partitionTargetsChanged) {
      this.retryFailedSlots(timestamp);
      return;
    }
    this.lastPartitionTerrainTargets = partitionTargets;
    chunkState[0] = currentChunk.chunkX;
    chunkState[1] = currentChunk.chunkZ;
    chunkState[2] = predictedChunk.chunkX;
    chunkState[3] = predictedChunk.chunkZ;
    this.focusChunkKey = `${currentChunk.chunkX}:${currentChunk.chunkZ}`
      + `|${predictedChunk.chunkX}:${predictedChunk.chunkZ}`;
    this.clock += 1;
    if (this.commitQueue.size > 1) {
      this.commitQueue.reprioritize((job) => (
        job.slot?.descriptor
          ? commitPriority({ descriptor: job.slot.descriptor, focusChunk: currentChunk, velocity })
          : Number.POSITIVE_INFINITY
      ));
    }
    this.worldStore.reprioritizePendingChunks?.((chunkX, chunkZ) => Math.max(
      Math.abs(chunkX - currentChunk.chunkX),
      Math.abs(chunkZ - currentChunk.chunkZ),
    ));

    const radius = ring ? Math.min(this.streamingConfig.loadRadius, frameArchitecture.exit.radius) : this.streamingConfig.loadRadius;
    const selection = selectTerrainResidentDescriptors({
      focusWorld,
      velocity,
      tileSize,
      chunkSize: this.chunkSize,
      loadRadius: radius,
      unloadRadius: ring ? radius : this.streamingConfig.unloadRadius,
      prefetchSeconds,
      slotCount: this.slots.length,
    });
    const plan = createTerrainSlotPlan({
      slots: this.slots,
      targets: applyPartitionTerrainTargets({
        selection,
        candidates: partitionTargets,
        loadRadius: this.streamingConfig.loadRadius,
        slotCount: this.slots.length,
        chunkSize: this.chunkSize,
        tileSize,
      }),
      focusChunk: selection.currentChunk,
    });
    const reassigned = plan.assignments.filter(({ evictedKey }) => evictedKey).length;
    if (reassigned > Math.max(1, Math.floor(this.slots.length / 2))) {
      this.emitStreaming(Object.freeze({
        kind: 'mass-chunk-reassignment',
        count: reassigned,
      }));
    }
    const reprioritizeWorker = this.worldStore.chunkWorker?.reprioritize;
    for (const slotIndex of plan.retained) {
      const slot = this.slots[slotIndex];
      slot.lastUsed = this.clock;
      if (slot.loading && slot.descriptor && typeof reprioritizeWorker === 'function') {
        const nextPriority = Math.max(
          Math.abs(slot.descriptor.chunkX - selection.currentChunk.chunkX),
          Math.abs(slot.descriptor.chunkZ - selection.currentChunk.chunkZ),
        );
        this.worldStore.chunkWorker.reprioritize(slot.descriptor.chunkX, slot.descriptor.chunkZ, nextPriority);
      }
    }
    for (const assignment of plan.assignments) {
      const slot = this.slots[assignment.slotIndex];
      // If this slot held a chunk that's no longer wanted and its generation
      // hasn't started, drop it so a wanted chunk can take the worker instead.
      if (assignment.evictedKey && slot.descriptor
          && typeof this.worldStore.cancelChunk === 'function'
          && !desired?.byKey.has(slot.key)) {
        this.worldStore.cancelChunk(slot.descriptor.chunkX, slot.descriptor.chunkZ);
      }
      void this.assignSlot(slot, assignment.descriptor);
    }
    this.retryFailedSlots(timestamp);
    this.positionSlots();
  }

  retryFailedSlots(timestamp) {
    if (timestamp < (this.nextRetryAt ?? Number.POSITIVE_INFINITY)) return;
    let nextRetryAt = Number.POSITIVE_INFINITY;
    for (const slot of this.slots) {
      if (slot.loading || !slot.descriptor || slot.retryAt == null) continue;
      if (timestamp >= slot.retryAt) {
        void this.assignSlot(slot, slot.descriptor, { retainVisible: slot.mesh.visible });
      } else {
        nextRetryAt = Math.min(nextRetryAt, slot.retryAt);
      }
    }
    this.nextRetryAt = nextRetryAt;
  }

  resetVelocityPrediction() {
    this.focusVelocity.x = 0;
    this.focusVelocity.z = 0;
    this.lastFocus = null;
    this.lastFocusTimestamp = null;
  }

  calculateVelocity(focusWorld, timestamp) {
    const velocity = this.focusVelocity;
    velocity.x = 0;
    velocity.z = 0;
    if (this.lastFocus && Number.isFinite(this.lastFocusTimestamp)) {
      const elapsedSeconds = (timestamp - this.lastFocusTimestamp) / 1000;
      if (elapsedSeconds > 0 && elapsedSeconds <= 1.0) {
        const deltaSeconds = Math.max(0.001, elapsedSeconds);
        const dx = focusWorld.x - this.lastFocus.x;
        const dz = focusWorld.z - this.lastFocus.z;
        if (Math.hypot(dx, dz) <= Math.max(2 * this.chunkWorldSize, 250 * deltaSeconds)) {
          velocity.x = dx / deltaSeconds;
          velocity.z = dz / deltaSeconds;
        }
      }
    }
    if (this.lastFocus) {
      this.lastFocus.x = focusWorld.x;
      this.lastFocus.z = focusWorld.z;
    } else {
      this.lastFocus = { x: focusWorld.x, z: focusWorld.z };
    }
    this.lastFocusTimestamp = timestamp;
    return velocity;
  }

  async assignSlot(slot, descriptor, { retainVisible } = {}) {
    if (this.disposed) return;
    PerfCounters.inc('terrainAssignSlots');
    const previousDescriptor = slot.activeDescriptor ?? slot.descriptor ?? null;
    const keepVisible = retainVisible ?? Boolean(slot.mesh.visible && slot.page && previousDescriptor);
    slot.token += 1;
    const token = slot.token;
    slot.key = descriptor.key;
    slot.descriptor = descriptor;
    slot.lastUsed = this.clock;
    slot.loading = true;
    slot.retryAt = null;
    slot.requestedAt = performance.now();
    if (keepVisible) {
      slot.activeDescriptor = previousDescriptor ?? descriptor;
    } else {
      this.drawPreparation?.cancel?.(slot.mesh);
      slot.desiredMaterial = null;
      slot.activeDescriptor = null;
      slot.mesh.visible = false;
    }
    this.positionSlot(slot);

    const requestPriority = this.focusChunk
      ? Math.max(
        Math.abs(descriptor.chunkX - this.focusChunk.chunkX),
        Math.abs(descriptor.chunkZ - this.focusChunk.chunkZ),
      )
      : 0;
    const fetchPromise = Promise.resolve()
      .then(() => {
        if (this.disposed || slot.token !== token) return null;
        return this.worldStore.requestChunk(
          descriptor.chunkX,
          descriptor.chunkZ,
          { priority: requestPriority },
        );
      })
      .then((page) => {
        if (this.disposed || slot.token !== token || slot.key !== descriptor.key) {
          if (slot.token === token) {
            slot.loading = false;
          }
          this.streamingMetrics?.recordStaleResultRejected();
          return;
        }
        if (Number.isFinite(slot.requestedAt)) {
          this.streamingMetrics?.recordRequestToCpu(performance.now() - slot.requestedAt);
        }
        this.commitQueue.enqueue(createTerrainCommitJob({
          slot,
          page,
          token,
          priority: commitPriority({
            descriptor,
            focusChunk: this.focusChunk,
            velocity: this.focusVelocity,
          }),
        }));
      })
      .catch((error) => {
        if (!this.disposed && slot.token === token) {
          slot.loading = false;
          // Retained slots are otherwise skipped even after a focus change.
          // Back off instead of leaving a permanent hole or retrying every frame.
          slot.retryAt = error?.streamingUnavailable ? null
            : performance.now() + TERRAIN_REQUEST_RETRY_DELAY_MS;
          if (slot.retryAt !== null) {
            this.nextRetryAt = Math.min(
              this.nextRetryAt ?? Number.POSITIVE_INFINITY,
              slot.retryAt,
            );
          }
        }
        // Cancellation is an intentional optimization, not a failure.
        if (!this.disposed && !error?.cancelled) {
          console.error('Terrain chunk request failed.', error);
        }
      });

    slot.pendingFetch = fetchPromise;
    this.pendingFetches.add(fetchPromise);
    try {
      await fetchPromise;
    } finally {
      if (slot.pendingFetch === fetchPromise) slot.pendingFetch = null;
      this.pendingFetches.delete(fetchPromise);
    }
  }

  ensurePageRenderPixels(page) {
    if (this.worldStore.renderPagesPreparedInWorker) {
      if (page.renderPixelsDirty) throw new Error('Terrain publication requires a current worker page.');
      return page;
    }
    if (page.tilePixels && page.surfaceMaskPixels && !page.renderPixelsDirty) {
      return page;
    }
    if (typeof this.worldStore.refreshPageRenderPixels === 'function') {
      return this.worldStore.refreshPageRenderPixels(page);
    }
    return enrichPageRenderPixels(
      page,
      (cellX, cellZ) => this.worldStore.getTile(cellX, cellZ),
      {...this.surfaceMaskConfig, worldSeed:this.worldStore.generator?.toMetadata?.().seed ?? 0},
      tileId => this.worldStore.generator?.getTileDefinition?.(tileId),
      {sampleHeight:(x,z)=>this.worldStore.getHeight(x,z),
        sampleWater:(x,z)=>this.worldStore.sampleWater?.(x,z) ?? this.worldStore.generator?.sampleWater?.(x,z),
        sampleEnvironmentClimate:(x,z,out)=>this.worldStore.generator?.sampleEnvironmentClimate?.(x,z,out),
        sampleBiome:(x,z)=>this.worldStore.generator?.sampleBiome?.(x,z),
        settledShare:(x,z)=>this.worldStore.generator?.settledShare?.(x,z) ?? 0},
    );
  }

  /**
   * Main-thread materialization only: typed-array copies + texture flags.
   * Must not call getTile / generate masks (worker already did that).
   */
  commitPage(slot, page) {
    const ready = this.ensurePageRenderPixels(page);
    if (!ready.tilePixels || !ready.surfaceMaskPixels) {
      throw new Error('Terrain page commit requires tilePixels and surfaceMaskPixels.');
    }
    const streamedIn = slot.page !== ready;
    const commitStartedAt = performance.now();
    slot.texturePixels.set(ready.tilePixels);
    slot.surfaceMaskPixels.set(ready.surfaceMaskPixels);
    if (ready.surfaceMaskTexturePixels) slot.surfaceMaskTexturePixels.set(ready.surfaceMaskTexturePixels);
    else padSurfaceMaskByClamping(ready.surfaceMaskPixels, this.chunkSize, slot.surfaceMaskTexturePixels);
    slot.heightPixels.set(ready.heights);
    fitSlotBounds(slot.mesh.geometry, ready.heights, this.chunkWorldSize);
    this.attachOccluderProxy(slot, ready);
    slot.tileTexture.needsUpdate = true;
    slot.surfaceMaskTexture.needsUpdate = true;
    slot.heightTexture.needsUpdate = true;
    slot.page = ready;
    slot.regionalProfile = null;
    slot.pageRevision = ready.revision;
    slot.activeDescriptor = slot.descriptor;
    this.positionSlot(slot);
    if (this.sharedTerrainMaterial) this.selectTerrainMaterial(slot);
    this.contentRevision = (this.contentRevision ?? 0) + 1;
    slot.mesh.visible = true;
    slot.loading = false;
    slot.retryAt = null;
    if (streamedIn) {
      this.emitStreaming(Object.freeze({
        kind: 'chunk-streamed-in',
        chunkX: slot.descriptor.chunkX,
        chunkZ: slot.descriptor.chunkZ,
      }));
    }
    const textureCommitMs = performance.now() - commitStartedAt;
    if (Number.isFinite(slot.requestedAt)) {
      const readinessMs = performance.now() - slot.requestedAt;
      this.streamingMetrics?.recordRequestToGpu(readinessMs);
      this.streamingMetrics?.recordRequestToActive(readinessMs);
      slot.requestedAt = null;
    }
    PerfCounters.inc('terrainUploadPages');
    PerfCounters.inc('textureCommitMs', textureCommitMs);
    PerfCounters.set('textureCommit', textureCommitMs);
    const timings = ready.timings;
    if (timings) {
      if (Number.isFinite(timings.workerCompleteMs)) {
        PerfCounters.inc('workerCompleteMs', timings.workerCompleteMs);
        PerfCounters.set('workerComplete', timings.workerCompleteMs);
      }
      if (Number.isFinite(timings.queueWaitMs)) {
        PerfCounters.inc('queueWaitMs', timings.queueWaitMs);
        PerfCounters.set('queueWait', timings.queueWaitMs);
      }
      if (Number.isFinite(timings.tilePixelsMs)) {
        PerfCounters.inc('tilePixelsMs', timings.tilePixelsMs);
        PerfCounters.set('tilePixels', timings.tilePixelsMs);
      }
      if (Number.isFinite(timings.surfaceMaskMs)) {
        PerfCounters.inc('surfaceMaskMs', timings.surfaceMaskMs);
        PerfCounters.set('surfaceMask', timings.surfaceMaskMs);
      }
      if (Number.isFinite(timings.grassScatterMs)) {
        PerfCounters.inc('grassScatterMs', timings.grassScatterMs);
        PerfCounters.set('grassScatter', timings.grassScatterMs);
      }
      if (Number.isFinite(timings.flowerScatterMs)) {
        PerfCounters.inc('flowerScatterMs', timings.flowerScatterMs);
        PerfCounters.set('flowerScatter', timings.flowerScatterMs);
      }
    }
    const bytes = terrainPageUploadBytes(slot, ready);
    PerfCounters.inc('textureBytesUploaded', bytes);
  }

  /**
   * Per-frame commit budget adapts to motion and backlog: stay conservative
   * while moving, including a chunk-boundary backlog. CPU copy time does not
   * include the GPU uploads and new draws that publication triggers later.
   */
  adaptiveCommitBudget() {
    const speed = Math.hypot(this.focusVelocity.x, this.focusVelocity.z);
    const moving = speed > TERRAIN_MOVING_SPEED_EPSILON;
    return moving ? this.maxCommitsPerFrameMoving : this.maxCommitsPerFrameIdle;
  }

  isCommitJobCurrent(job) {
    return !this.disposed
      && job.slot.token === job.token
      && job.slot.key === job.slot.descriptor?.key;
  }

  peekCommitUploadBytes() {
    return this.commitQueue.peekUploadBytes((job) => this.isCommitJobCurrent(job));
  }

  flushUploadQueue(options = {}) {
    if (this.disposed || this.commitQueue.size === 0) {
      return { committed: 0, remaining: 0, maxQueuedAgeMs: 0 };
    }
    const flushOptions = options.maxCommits === undefined
      ? { ...options, maxCommits: this.adaptiveCommitBudget() }
      : options;
    const result = this.commitQueue.flush(
      (job) => {
        const waitMs = performance.now() - job.enqueuedAt;
        PerfCounters.inc('commitQueueWaitMs', waitMs);
        PerfCounters.set('commitQueueWait', waitMs);
        this.commitPage(job.slot, job.page);
      },
      (job) => (
        !this.disposed
        && job.slot.token === job.token
        && job.slot.key === job.slot.descriptor?.key
      ),
      flushOptions,
    );
    // Max since the last PerfCounters.reset, so a perf run reports its own waits.
    PerfCounters.set('maxQueuedCommitAgeMs', Math.max(PerfCounters.get('maxQueuedCommitAgeMs'), result.maxQueuedAgeMs));
    return result;
  }

  async drainSpawnRingUploads(radius = 1) {
    const focus = this.focusChunk;
    const isCurrent = (job) => (
      !this.disposed
      && job.slot.token === job.token
      && job.slot.key === job.slot.descriptor?.key
    );
    while (!this.disposed) {
      this.commitQueue.drain((job) => this.commitPage(job.slot, job.page), isCurrent);
      if (!focus) break;
      const ringFetches = [];
      for (const slot of this.slots) {
        const desc = slot.descriptor;
        if (!desc || !slot.pendingFetch) continue;
        if (Math.max(Math.abs(desc.chunkX - focus.chunkX), Math.abs(desc.chunkZ - focus.chunkZ)) <= radius) {
          ringFetches.push(slot.pendingFetch);
        }
      }
      if (ringFetches.length === 0) break;
      await Promise.allSettled(ringFetches);
    }
    if (!this.disposed) {
      this.commitQueue.drain((job) => this.commitPage(job.slot, job.page), isCurrent);
    }
  }

  async drainPendingUploads() {
    while (!this.disposed && (this.pendingFetches.size > 0 || this.commitQueue.size > 0)) {
      if (this.pendingFetches.size > 0) {
        await Promise.allSettled([...this.pendingFetches]);
      }
      this.commitQueue.drain(
        (job) => this.commitPage(job.slot, job.page),
        (job) => (
          !this.disposed
          && job.slot.token === job.token
          && job.slot.key === job.slot.descriptor?.key
        ),
      );
    }
  }

  /** Editor paint/sculpt path — mark dirty then memcpy commit. */
  selectTerrainMaterial(slot) {
    const page = slot.page;
    if (!page || !this.sharedTerrainMaterial) return;
    const focus = this.focusChunk;
    const desc = slot.activeDescriptor ?? slot.descriptor;
    const chunkDistance = focus && desc
      ? Math.max(Math.abs(desc.chunkX - focus.chunkX), Math.abs(desc.chunkZ - focus.chunkZ))
      : 0;
    const slotData = slot.mesh.userData[TERRAIN_SLOT_KEY];
    const bakeState = getTerrainMaterialBakeGpuState(slot.mesh);
    let desired;
    const far = chunkDistance >= 3 && this.sharedTerrainMaterial.far;
    const retaining = slot.material?.userData?.residentTerrainLayers;
    let layers = null;
    if (frameArchitecture.gpuTerrainLayers && (far || retaining) && this.slots?.length) {
      this.residentLayers ??= new TerrainResidentLayers(this.renderer, this.slots);
      layers = this.residentLayers.publish(slot);
      if (retaining && !layers) {
        slot.mesh.material = slot.material = this.sharedTerrainMaterial.far(slotData, bakeState);
      }
    }
    if (far) {
      desired = this.sharedTerrainMaterial.far(slotData, bakeState, layers);
    } else if ((chunkDistance === 2 || this.progressiveStartupTerrain) && this.sharedTerrainMaterial.medium) {
      desired = this.sharedTerrainMaterial.medium(slotData, bakeState);
    } else if (this.stylizedConfig.enhancements?.regionalTerrainProfiles) {
      const { wet, features } = terrainSlotRegionalProfile(slot, this.stylizedConfig);
      desired = this.sharedTerrainMaterial(slotData, bakeState, wet, features);
    } else {
      desired = this.sharedTerrainMaterial(slotData, bakeState, true, FULL_TERRAIN_FEATURES);
    }
    if (slot.desiredMaterial === desired && slot.material === desired) return;
    slot.desiredMaterial = desired;
    const preparation = this.drawPreparation;
    // A visible slot keeps its old material meanwhile, so its request replaces something on screen.
    if (!preparation || preparation.isMaterialReady(slot.mesh, desired)) {
      preparation?.cancel?.(slot.mesh);
      slot.mesh.material = desired;
      slot.material = desired;
    } else preparation.requestMaterial(slot.mesh, desired, slot.mesh.visible ? DRAW_PRIORITY.CRITICAL : DRAW_PRIORITY.VISIBLE_SOON);
  }

  getReflectionTerrainMaterial() {
    const slot = this.slots[0];
    if (!slot || !this.sharedTerrainMaterial?.reflection) return null;
    return this.sharedTerrainMaterial.reflection(
      slot.mesh.userData[TERRAIN_SLOT_KEY],
      getTerrainMaterialBakeGpuState(slot.mesh),
    );
  }

  retireRegionalMaterials(now, idleMs, limit) {
    const active = new Set(this.drawPreparation?.compilingMaterials?.keys());
    for (const slot of this.slots) {
      if (slot.mesh.material) active.add(slot.mesh.material);
      if (slot.desiredMaterial) active.add(slot.desiredMaterial);
      const staged = this.drawPreparation?.stagedMaterials?.get(slot.mesh);
      if (staged) active.add(staged);
    }
    return this.sharedTerrainMaterial?.retireIdle(active, now, idleMs, limit) ?? 0;
  }

  finishProgressiveStartupTerrain() {
    if (!this.progressiveStartupTerrain) return;
    this.progressiveStartupTerrain = false;
    this.updateTerrainMaterialProfiles();
  }

  updateTerrainMaterialProfiles() {
    let settled = !this.progressiveStartupTerrain;
    let drawn = 0;
    for (const slot of this.slots) {
      if (slot.page && slot.mesh.visible) { this.selectTerrainMaterial(slot); drawn++; }
      const desired = slot.desiredMaterial;
      if (!desired || slot.material === desired || !slot.mesh.visible) continue;
      if (this.drawPreparation?.isMaterialReady(slot.mesh, desired)) {
        slot.material = desired;
        slot.mesh.material = desired;
      } else settled = false;
    }
    if (settled && drawn > 0) assetStartupTelemetry.markFullTerrain();
  }

  uploadPage(slot, page) {
    slot.token += 1;
    page.renderPixelsDirty = true;
    this.commitPage(slot, page);
  }

  positionSlots() {
    for (const slot of this.slots) {
      this.positionSlot(slot);
    }
    if (this.preview.visible && this.preview.userData.cell) {
      this.positionPreview(this.preview.userData.cell);
    }
  }

  positionSlot(slot) {
    const visualDescriptor = slot.activeDescriptor ?? slot.descriptor;
    if (!visualDescriptor) {
      return;
    }
    const render = this.floatingOrigin.toRender(
      visualDescriptor.centerWorldX,
      visualDescriptor.centerWorldZ,
    );
    slot.mesh.position.set(render.x, 0, render.z);
    slot.chunkCenter.value.set(visualDescriptor.centerWorldX, visualDescriptor.centerWorldZ);
    slot.coastPatterns.update(visualDescriptor.centerWorldX, visualDescriptor.centerWorldZ);
    slot.transitionPatterns.update(visualDescriptor.centerWorldX, visualDescriptor.centerWorldZ);
  }

  onWorldChange(change) {
    if (change.kind === 'reset') {
      this.commitQueue.clear();
      for (const slot of this.slots) {
        if (slot.descriptor) {
          void this.assignSlot(slot, slot.descriptor, { retainVisible: false });
        }
      }
      return;
    }
    const coordinates = change.cells ?? change.vertices ?? [];
    const affected = new Set();
    const coastalHalo = change.kind === 'tile' ? this.worldStore.coastalTileHalo ?? 0 : 0;
    const radius = Math.max(1, this.surfaceMaskChunkRadius, Math.floor(coastalHalo / this.chunkSize) + 1);
    for (const coordinate of coordinates) {
      const chunkX = Math.floor(coordinate.x / this.chunkSize);
      const chunkZ = Math.floor(coordinate.z / this.chunkSize);
      const minimumOffset = this.worldStore.renderPagesPreparedInWorker ? -radius
        : change.kind === 'tile' ? -this.surfaceMaskChunkRadius : -1;
      const maximumOffset = this.worldStore.renderPagesPreparedInWorker ? radius
        : change.kind === 'tile' ? this.surfaceMaskChunkRadius : 0;
      for (let offsetZ = minimumOffset; offsetZ <= maximumOffset; offsetZ += 1) {
        for (let offsetX = minimumOffset; offsetX <= maximumOffset; offsetX += 1) {
          affected.add(`${chunkX + offsetX}:${chunkZ + offsetZ}`);
        }
      }
    }
    for (const slot of this.slots) {
      if (slot.key && affected.has(slot.key)) {
        if (this.worldStore.renderPagesPreparedInWorker) {
          // Keep the last valid visual while workers resolve the authored edit.
          // A new token also invalidates any queued publication of the old page.
          void this.assignSlot(slot, slot.descriptor, { retainVisible: true });
          continue;
        }
        const page = this.worldStore.getChunk(slot.descriptor.chunkX, slot.descriptor.chunkZ);
        if (change.kind === 'tile') {
          page.renderPixelsDirty = true;
        }
        this.uploadPage(slot, page);
      }
    }
    if (change.kind === 'height' && this.preview.visible && this.preview.userData.cell) {
      this.positionPreview(this.preview.userData.cell);
    }
  }

  refreshAll() {
    for (const slot of this.slots) {
      if (slot.descriptor) {
        if (this.worldStore.renderPagesPreparedInWorker) {
          void this.assignSlot(slot, slot.descriptor, { retainVisible: true });
          continue;
        }
        const page = this.worldStore.getChunk(slot.descriptor.chunkX, slot.descriptor.chunkZ);
        this.uploadPage(slot, page);
      }
    }
    this.positionSlots();
  }

  updatePatch() {
    // World-store notifications update resident slots directly.
  }

  updateHeightPatch() {
    // World-store notifications update resident slots directly.
  }

  pickWorld(clientX, clientY, camera) {
    const bounds = this.renderer.domElement.getBoundingClientRect();
    if (bounds.width === 0 || bounds.height === 0) {
      return null;
    }
    this.pointer.x = ((clientX - bounds.left) / bounds.width) * 2 - 1;
    this.pointer.y = -((clientY - bounds.top) / bounds.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, camera);
    this.pickPlane.constant = 0;
    if (!this.raycaster.ray.intersectPlane(this.pickPlane, this.pickPoint)) {
      return null;
    }
    for (let iteration = 0; iteration < PICK_ITERATIONS; iteration += 1) {
      const height = this.getWorldHeight(this.pickPoint.x, this.pickPoint.z);
      this.pickPlane.constant = -height;
      if (!this.raycaster.ray.intersectPlane(this.pickPlane, this.pickPoint)) {
        return null;
      }
    }
    return Object.freeze({ x: this.pickPoint.x, z: this.pickPoint.z });
  }

  pickCell(clientX, clientY, camera) {
    const world = this.pickWorld(clientX, clientY, camera);
    if (!world) {
      return null;
    }
    const canonical = this.floatingOrigin.toCanonical(world.x, world.z);
    return worldToCell(canonical.x, canonical.z, this.worldStore.tileSize);
  }

  /** Whether a streamed slot currently draws this chunk's ground. */
  isChunkDrawn(chunkX, chunkZ) {
    return this.slots.some((slot) => slot.mesh.visible
      && (slot.activeDescriptor ?? slot.descriptor)?.chunkX === chunkX
      && (slot.activeDescriptor ?? slot.descriptor)?.chunkZ === chunkZ);
  }

  getWorldHeight(renderX, renderZ) {
    const canonical = this.floatingOrigin.toCanonical(renderX, renderZ);
    return this.getCanonicalHeight(canonical.x, canonical.z);
  }

  getCanonicalHeight(worldX, worldZ) {
    const cellX = worldX / this.worldStore.tileSize;
    const cellZ = -worldZ / this.worldStore.tileSize;
    return this.heightField.sample(cellX, cellZ);
  }

  /**
   * World-unit distance to the nearest water tile, or Infinity past the
   * configured range. Backs the riparian term in the forest habitat field, which
   * accepts this as an optional provider. Measured from the canonical tile map so
   * it cannot vary with chunk residency or approach direction.
   */
  getCanonicalWaterDistance(worldX, worldZ) {
    if (!this.waterDistanceField) return Number.POSITIVE_INFINITY;
    return this.waterDistanceField.worldDistanceAt(worldX, worldZ);
  }

  setPreview(cell, brushSize, color) {
    if (!cell) {
      this.preview.visible = false;
      this.preview.userData.cell = null;
      return;
    }
    this.preview.userData.cell = cell;
    this.positionPreview(cell);
    this.preview.scale.set(brushSize, brushSize, 1);
    this.preview.material.color.set(color);
    this.preview.visible = true;
  }

  positionPreview(cell) {
    const world = this.cellToWorld(cell.x, cell.z);
    this.preview.position.set(world.x, world.y + PREVIEW_HEIGHT_OFFSET, world.z);
  }

  cellToWorld(x, z) {
    const canonical = cellCenterToWorld(x, z, this.worldStore.tileSize);
    const render = this.floatingOrigin.toRender(canonical.x, canonical.z);
    return {
      x: render.x,
      y: this.heightField.getCellHeight(x, z),
      z: render.z,
    };
  }

  boundsToWorld(bounds) {
    const min = this.cellToWorld(bounds.minX, bounds.minZ);
    const max = this.cellToWorld(bounds.maxX, bounds.maxZ);
    return {
      x: (min.x + max.x) / 2,
      y: (min.y + max.y) / 2,
      z: (min.z + max.z) / 2,
    };
  }

  updateFloatingOrigin(renderFocus) {
    const event = this.floatingOrigin.update(renderFocus);
    if (event) {
      this.positionSlots();
    }
    return event;
  }

  dispose() {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.shaderProfiler?.detach();
    this.shaderProfiler = null;
    this.surfaceAnisotropy?.dispose();
    this.emptyDrawSkip?.dispose();
    this.shaderModuleRelease?.dispose();
    this.samplerPruning?.dispose();
    if (typeof this.worldStore.cancelChunk === 'function') {
      for (const slot of this.slots) {
        if (slot.loading && slot.descriptor) {
          this.worldStore.cancelChunk(slot.descriptor.chunkX, slot.descriptor.chunkZ);
        }
      }
    }
    this.commitQueue.clear();
    this.pendingFetches.clear();
    this.streamingListeners.clear();
    this.setAnimationLoop(null);
    this.unsubscribeWorld?.();
    this.preview.geometry.dispose();
    this.preview.material.dispose();
    for (const slot of this.slots) {
      this.drawPreparation?.cancel?.(slot.mesh);
      slot.desiredMaterial = null;
    }
    this.residentLayers?.dispose();
    if (this.sharedTerrainMaterial) this.sharedTerrainMaterial.dispose();
    else new Set(this.slots.map(slot => slot.material)).forEach(material => material.dispose());
    this.coastalSwash?.dispose();
    this.valleyFog?.dispose();
    this.valleyFogSampling?.dispose();
    this.groundPatchCache?.clear();
    this.valleyFog = null;
    for (const slot of this.slots) {
      this.scene.remove(slot.mesh);
      slot.mesh.dispatchEvent({ type: 'dispose' });
      slot.tileTexture.dispose();
      slot.surfaceMaskTexture.dispose();
      slot.mesh.userData?.occlusionGeometry?.dispose();
      slot.heightTexture.dispose();
      slot.forestFloorTexture.dispose();
    }
    this.geometry.dispose();
    this.godRays.dispose();
    this.occlusion?.dispose();
    this.transferAudit?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
