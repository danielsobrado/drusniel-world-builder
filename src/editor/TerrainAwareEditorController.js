import { EditorController } from './EditorController.js';
import { RoadsideDetailsStore } from './roadside/RoadsideDetailsStore.js';
import { evaluateObjectSurface } from './TerrainPlacement.js';
import { createWorldDocument, loadWorldDocument } from './WorldDocument.js';
import { emptyEnvironmentLooks, validateEnvironmentLooks } from './environment/EnvironmentLooks.js';
import { worldToCell } from './world/WorldCoordinates.js';
import { hasForestEdits } from './forest/ForestEditDocument.js';
import { SettlementSamplingPreparation } from './world/settlements/SettlementSamplingPreparation.js';
import { withSettlementData } from './world/settlements/SettlementData.js';
import { preparedWaterTerrain, installPreparedWaterTerrain, releasePreparedWaterTerrain } from './water/PreparedWaterTerrain.js';

function cloneCampaign(campaign) {
  return campaign ? structuredClone(campaign) : null;
}

function notifyListeners(listeners, payload, label) {
  for (const listener of listeners) {
    try {
      listener(payload);
    } catch (error) {
      console.error(`${label} listener failed.`, error);
    }
  }
}

function restoreAuxiliaryLoadState({
  proceduralAssetManager,
  previousProceduralAssets,
  constructionMaterialStore,
  previousConstructionMaterials,
  constructionStore,
  previousConstructions,
  biomeAssetPalette,
  previousBiomeAssets,
  sceneSettingsConsumer,
  previousSceneSettings,
  inventoryStore,
  previousInventory,
  inventoryCommitted,
}) {
  const errors = [];
  const restore = (enabled, operation) => {
    if (!enabled) return;
    try {
      operation();
    } catch (error) {
      errors.push(error);
    }
  };

  restore(
    proceduralAssetManager && previousProceduralAssets !== null,
    () => proceduralAssetManager.replaceAll(previousProceduralAssets),
  );
  restore(
    constructionMaterialStore && previousConstructionMaterials !== null,
    () => constructionMaterialStore.loadDocument(previousConstructionMaterials),
  );
  restore(
    constructionStore && previousConstructions !== null,
    () => constructionStore.replaceAll(previousConstructions),
  );
  restore(
    biomeAssetPalette && previousBiomeAssets !== null,
    () => biomeAssetPalette.replaceDocument(previousBiomeAssets),
  );
  restore(
    sceneSettingsConsumer && previousSceneSettings !== null,
    () => sceneSettingsConsumer(previousSceneSettings),
  );
  restore(
    inventoryCommitted && inventoryStore && previousInventory !== null,
    () => inventoryStore.replaceDocument(previousInventory, { emit: false }),
  );
  return errors;
}

export class TerrainAwareEditorController extends EditorController {
  constructor(options) {
    super(options);
    this.environmentLooks = emptyEnvironmentLooks();
    this.voxelStampStore = options.voxelStampStore ?? null;
    this.worldStore = options.worldStore ?? options.tileMap?.worldStore ?? null;
    this.campaign = null;
    this.importWarnings = [];
    this.focusProvider = null;
    this.proceduralAssetManager = options.proceduralAssetManager ?? null;
    this.biomeAssetPalette = options.biomeAssetPalette ?? null;
    this.sceneSettingsProvider = null;
    this.sceneSettingsConsumer = null;
    this.inventoryStore = options.inventoryStore ?? null;
  }
  get roadsideDetails() { return this._roadsideDetails ??= new RoadsideDetailsStore(); }

  getState() {
    return {
      ...super.getState(),
      voxelStampCount: this.voxelStampStore?.size ?? 0,
      worldStats: this.worldStore?.getStats() ?? null,
      campaignSource: this.campaign?.source ?? null,
    };
  }

  emitState() {
    notifyListeners(this.listeners, this.getState(), 'Editor state');
  }

  emitMap(final = true) {
    notifyListeners(this.mapListeners, { final }, 'Editor map');
  }

  emitHover(cell) {
    if (this.hoverSamplingDisposed) return;
    this.pendingHoverCell = cell;
    if (cell && this.worldStore?.chunkWorker && typeof requestAnimationFrame === 'function') {
      this.hoverSampling ??= new SettlementSamplingPreparation(this.worldStore);
      const size = this.worldStore.chunkSize, x = Math.floor(cell.x / size), z = Math.floor(cell.z / size);
      const budget = this.terrainView.queryWorkBudget;
      const prepare = () => this.hoverSampling.prepare({ minX: (x - 1) * size, maxX: (x + 2) * size,
        minZ: (z - 1) * size, maxZ: (z + 2) * size }, budget?.shouldYield);
      if (!(budget?.runner ?? (run => run()))(prepare)) {
        if (!this.hoverSamplingQueued) {
          this.hoverSamplingQueued = true;
          requestAnimationFrame(() => { this.hoverSamplingQueued = false; this.emitHover(this.pendingHoverCell); });
        }
        return;
      }
    } else if (!cell) this.hoverSampling?.dispose();
    const tileId = cell ? this.tileMap.get(cell.x, cell.z) : null;
    const tile = tileId === null ? null : this.tileMap.getTileDefinition?.(tileId);
    const object = cell ? this.objectMap.findAt(cell.x, cell.z) : null;
    const objectDefinition = object
      ? this.objectMap.getDefinition(object.definitionKey)
      : null;
    const height = cell ? this.heightField.getCellHeight(cell.x, cell.z) : null;
    notifyListeners(
      this.hoverListeners,
      cell ? { ...cell, height, tile, object, objectDefinition } : null,
      'Editor hover',
    );
  }

  emitNotice(message, isError = false) {
    notifyListeners(this.noticeListeners, { message, isError }, 'Editor notice');
  }

  getFocusCell() {
    const canonical = this.focusProvider
      ? this.focusProvider()
      : (() => {
        const renderFocus = this.editorCamera.getFocusWorld();
        return this.terrainView.floatingOrigin
          ? this.terrainView.floatingOrigin.toCanonical(renderFocus.x, renderFocus.z)
          : renderFocus;
      })();
    return worldToCell(canonical.x, canonical.z, this.tileMap.tileSize);
  }

  validateObjectPlacement({ definitionKey, x, z, rotation, ignoreObjectId = null }) {
    const objectValidation = this.objectMap.validatePlacement({
      definitionKey,
      x,
      z,
      rotation,
      ignoreObjectId,
    });
    if (!objectValidation.valid) {
      return objectValidation;
    }

    const definition = this.objectMap.getDefinition(definitionKey);
    const bounds = this.objectMap.getBounds(x, z, definitionKey, rotation);
    return evaluateObjectSurface({
      definition,
      heightField: this.heightField,
      bounds,
      tileSize: this.tileMap.tileSize,
      getWaterSample: (x, z) => this.terrainView.getCanonicalWater?.(x, z),
    });
  }

  rotateSelected() {
    const before = this.selectedObjectId
      ? this.objectMap.getById(this.selectedObjectId)
      : null;
    if (!before) {
      return;
    }

    const rotation = before.rotation + 1;
    const validation = this.validateObjectPlacement({
      definitionKey: before.definitionKey,
      x: before.x,
      z: before.z,
      rotation,
      ignoreObjectId: before.id,
    });
    if (!validation.valid) {
      this.emitNotice(validation.reason, true);
      return;
    }

    try {
      const after = this.objectMap.transform(before.id, {
        x: before.x,
        z: before.z,
        rotation,
      });
      this.commitHistory({ kind: 'object', before, after });
      this.refreshObjects();
      this.emitMap();
    } catch (error) {
      this.emitNotice(error.message, true);
    }
  }

  addVoxelStamp(input) {
    if (!this.voxelStampStore) {
      throw new Error('Voxel stamp storage is unavailable.');
    }
    const after = this.voxelStampStore.add(input);
    this.commitHistory({ kind: 'voxel-stamp', before: null, after });
    this.emitMap();
    return after;
  }

  clearVoxelStamps() {
    if (!this.voxelStampStore) {
      return;
    }
    const before = this.voxelStampStore.clear();
    if (before.length === 0) {
      return;
    }
    this.commitHistory({ kind: 'voxel-stamps', before, after: [] });
    this.emitMap();
  }

  applyHistory(entry, direction) {
    if (entry.kind === 'environment-looks') {
      this.publishEnvironmentLooks(direction === 'undo' ? entry.before : entry.after);
      return;
    }
    if (entry.kind === 'roadside-detail') {
      if (entry.object) this.objectMap.applyChange({ before: null, after: entry.object }, direction);
      this.roadsideDetails.replaceDocument(direction === 'undo' ? entry.before : entry.after);
      this.refreshObjects();
      return;
    }
    if (entry.kind === 'voxel-stamp') {
      this.voxelStampStore.applyChange(entry, direction);
      return;
    }
    if (entry.kind === 'voxel-stamps') {
      this.voxelStampStore.replaceAll(direction === 'undo' ? entry.before : entry.after);
      return;
    }
    if (entry.kind === 'infinite-world') {
      if (entry.beforeEnvironmentLooks) this.publishEnvironmentLooks(direction === 'undo' ? entry.beforeEnvironmentLooks : entry.afterEnvironmentLooks);
      this.roadsideDetails.replaceDocument(direction === 'undo' ? entry.beforeRoadside : entry.afterRoadside);
      this.worldStore.restoreSnapshot(
        direction === 'undo' ? entry.beforeWorld : entry.afterWorld,
      );
      this.objectMap.replaceAll(
        direction === 'undo' ? entry.beforeObjects : entry.afterObjects,
      );
      this.voxelStampStore?.replaceAll(
        direction === 'undo' ? entry.beforeVoxelStamps : entry.afterVoxelStamps,
      );
      this.constructionStore?.replaceAll(
        direction === 'undo' ? entry.beforeConstructions : entry.afterConstructions,
      );
      this.campaign = cloneCampaign(
        direction === 'undo' ? entry.beforeCampaign : entry.afterCampaign,
      );
      this.importWarnings = direction === 'undo'
        ? [...(entry.beforeImportWarnings ?? [])]
        : [...(entry.afterImportWarnings ?? [])];
      this.setSelectedObject(null);
      this.setSelectedConstruction(null);
      this.terrainView.refreshAll();
      this.refreshObjects();
      return;
    }

    super.applyHistory(entry, direction);
    if (entry.kind === 'world' && this.voxelStampStore) {
      this.voxelStampStore.replaceAll(
        direction === 'undo' ? entry.beforeVoxelStamps : entry.afterVoxelStamps,
      );
    }
  }

  clearWorld() {
    if (!this.worldStore) {
      throw new Error('Clearing the world requires an infinite world store.');
    }
    const beforeWorld = this.worldStore.createSnapshot();
    const beforeEnvironmentLooks = this.environmentLooks;
    const beforeRoadside = this.roadsideDetails.toDocument();
    const beforeObjects = this.objectMap.clear();
    const beforeVoxelStamps = this.voxelStampStore?.clear() ?? [];
    const beforeConstructions = this.constructionStore?.clear() ?? [];
    const beforeCampaign = cloneCampaign(this.campaign);
    const beforeImportWarnings = [...this.importWarnings];
    if (beforeWorld.tileOverrides.length === 0
        && beforeWorld.heightOverrides.length === 0
        && !hasForestEdits(beforeWorld.forestEdits)
        && beforeObjects.length === 0
        && beforeVoxelStamps.length === 0
        && beforeConstructions.length === 0
        && beforeRoadside.suppressed.length === 0
        && beforeRoadside.enabled === undefined
        && !beforeCampaign
        && !Object.keys(beforeEnvironmentLooks.biomes).length
        && !beforeEnvironmentLooks.areas.length) {
      return;
    }
    this.worldStore.clearOverrides();
    this.campaign = null;
    this.importWarnings = [];
    const afterWorld = this.worldStore.createSnapshot();
    const afterEnvironmentLooks = emptyEnvironmentLooks();
    this.publishEnvironmentLooks(afterEnvironmentLooks);
    this.roadsideDetails.replaceDocument(null);
    this.commitHistory({
      kind: 'infinite-world',
      beforeRoadside,
      afterRoadside: this.roadsideDetails.toDocument(),
      beforeWorld,
      afterWorld,
      beforeEnvironmentLooks,
      afterEnvironmentLooks,
      beforeObjects,
      afterObjects: [],
      beforeVoxelStamps,
      afterVoxelStamps: [],
      beforeConstructions,
      afterConstructions: [],
      beforeCampaign,
      afterCampaign: null,
      beforeImportWarnings,
      afterImportWarnings: [],
    });
    this.setSelectedObject(null);
    this.setSelectedConstruction(null);
    this.terrainView.refreshAll();
    this.refreshObjects();
    this.emitMap();
  }

  publishEnvironmentLooks(document) {
    this.environmentLooks = document;
    this.environmentLookRenderer?.setDocument(document);
    this.onEnvironmentLooksChanged?.();
  }

  commitEnvironmentLooks(document) {
    const before = this.environmentLooks;
    const after = validateEnvironmentLooks(document, this.tileMap.tileSize);
    if (JSON.stringify(before) === JSON.stringify(after)) {
      this.environmentLookRenderer?.setDocument(before);
      return;
    }
    this.publishEnvironmentLooks(after);
    this.commitHistory({ kind: 'environment-looks', before, after });
    this.emitMap();
    this.emitState();
  }

  toDocument() {
    return {
      roadsideDetails: this.roadsideDetails.toDocument(),
      environmentLooks: structuredClone(this.environmentLooks),
      ...createWorldDocument(
        this.tileMap,
        this.heightField,
        this.objectMap,
        this.voxelStampStore,
      ),
      ...(this.campaign ? { campaign: cloneCampaign(this.campaign) } : {}),
      ...(this.importWarnings.length > 0 ? { importWarnings: [...this.importWarnings] } : {}),
      ...(this.proceduralAssetManager
        ? { proceduralAssets: this.proceduralAssetManager.toDocument() }
        : {}),
      ...(this.constructionStore
        ? { constructions: this.constructionStore.toDocument() }
        : {}),
      ...(this.constructionMaterialStore
        ? {
          // GC before serializing: the material document's own normalizer
          // collects presets nothing in *that document* references, and a
          // preset used only by a wall record is invisible to it. Projecting
          // each record's choice into the overrides makes the reference visible
          // so an imported image survives the round trip.
          constructionMaterials: (() => {
            this.constructionMaterialStore.gc(this.constructionStore?.list() ?? []);
            return this.constructionMaterialStore.toDocument();
          })(),
        }
        : {}),
      ...(this.biomeAssetPalette
        ? {
          visualConfig: {
            biomeAssets: this.biomeAssetPalette.toDocument(),
            ...(this.sceneSettingsProvider
              ? { sceneSettings: this.sceneSettingsProvider() }
              : {}),
          },
        }
        : {}),
      ...(this.inventoryStore
        ? { playerState: { inventory: this.inventoryStore.toDocument() } }
        : {}),
    };
  }

  loadDocument(document, options = {}) {
    const generation = this.loadGeneration = (this.loadGeneration ?? 0) + 1;
    const source = withSettlementData(document.world?.baseTerrain, document.campaign,
      { enabled: this.worldStore?.settlementsEnabled !== false });
    const metadata = document.world?.generator;
    if (this.worldStore?.chunkWorker && source?.rivers?.length && !preparedWaterTerrain(source, metadata)) {
      return this.worldStore.chunkWorker.request(0, 0, { priority: -1e9,
        sourcePreparation: { source, metadata } }).then(result => {
        if (generation !== this.loadGeneration || this.hoverSamplingDisposed || this.worldStore.disposed) throw new Error('World load was superseded.');
        options.assertCurrent?.();
        installPreparedWaterTerrain(source, metadata, result);
        try { return this.loadPreparedDocument({ ...document, world: { ...document.world, baseTerrain: source } }, options); }
        finally { releasePreparedWaterTerrain(source); }
      });
    }
    return this.loadPreparedDocument(document, options);
  }

  loadPreparedDocument(document, {
    preserveInventory = false,
    loadReason = 'WORLD_LOADED',
  } = {}) {
    const environmentLooks = validateEnvironmentLooks(document.environmentLooks, this.tileMap.tileSize);
    const previousProceduralAssets = this.proceduralAssetManager?.toDocument() ?? null;
    const previousConstructions = this.constructionStore?.toDocument() ?? null;
    const previousConstructionMaterials = this.constructionMaterialStore?.toDocument() ?? null;
    const previousBiomeAssets = this.biomeAssetPalette?.toDocument() ?? null;
    const previousSceneSettings = this.sceneSettingsProvider?.() ?? null;
    const previousInventory = this.inventoryStore?.toDocument() ?? null;
    const previousRoadside = this.roadsideDetails.toDocument();
    let inventoryCommitted = false;
    try {
      this.roadsideDetails.replaceDocument(document.roadsideDetails);
      if (this.inventoryStore) {
        const incoming = document.playerState?.inventory;
        if (preserveInventory && incoming == null) {
          // Keep the live player inventory across Azgaar / terrain-only imports.
        } else if (incoming != null) {
          this.inventoryStore.replaceDocument(incoming, { emit: false });
          inventoryCommitted = true;
        } else {
          this.inventoryStore.replaceDocument(null, { emit: false });
          inventoryCommitted = true;
        }
      }
      this.proceduralAssetManager?.replaceAll(document.proceduralAssets ?? []);
      // Materials load before the records that reference them, so a record's
      // preset id resolves the moment its geometry is built.
      this.constructionMaterialStore?.loadDocument(document.constructionMaterials ?? null);
      this.constructionStore?.replaceAll(document.constructions ?? []);
      if (document.visualConfig?.sceneSettings && this.sceneSettingsConsumer) {
        this.sceneSettingsConsumer(document.visualConfig.sceneSettings);
      } else if (document.visualConfig?.biomeAssets) {
        this.biomeAssetPalette?.replaceDocument(document.visualConfig.biomeAssets);
      } else {
        this.biomeAssetPalette?.reset();
      }
      loadWorldDocument(
        document,
        this.tileMap,
        this.heightField,
        this.objectMap,
        this.voxelStampStore,
        () => this.validateLoadedObjectSurfaces(),
      );
    } catch (error) {
      this.roadsideDetails.replaceDocument(previousRoadside);
      const rollbackErrors = restoreAuxiliaryLoadState({
        proceduralAssetManager: this.proceduralAssetManager,
        previousProceduralAssets,
        constructionMaterialStore: this.constructionMaterialStore,
        previousConstructionMaterials,
        constructionStore: this.constructionStore,
        previousConstructions,
        biomeAssetPalette: this.biomeAssetPalette,
        previousBiomeAssets,
        sceneSettingsConsumer: this.sceneSettingsConsumer,
        previousSceneSettings,
        inventoryStore: this.inventoryStore,
        previousInventory,
        inventoryCommitted,
      });
      if (rollbackErrors.length > 0) {
        throw new AggregateError(
          [error, ...rollbackErrors],
          'World load failed and auxiliary editor state could not be fully restored.',
        );
      }
      throw error;
    }
    if (inventoryCommitted) {
      this.inventoryStore.emit({
        kind: 'replace',
        before: previousInventory,
        after: this.inventoryStore.toDocument(),
      });
    }
    this.publishEnvironmentLooks(environmentLooks);
    this.campaign = cloneCampaign(document.campaign);
    this.importWarnings = Array.isArray(document.importWarnings)
      ? [...document.importWarnings]
      : [];
    this.terrainView.refreshAll();
    this.refreshObjects();
    this.undoStack = [];
    this.redoStack = [];
    this.setSelectedObject(null);
    this.setSelectedConstruction(null);
    if (this.importWarnings.length > 0) {
      this.emitNotice(this.importWarnings.join(' '));
    }
    this.emitMap();
    this.onDocumentLoaded?.(loadReason);
    this.emitState();
  }

  dispose() {
    this.loadGeneration = (this.loadGeneration ?? 0) + 1;
    this.hoverSamplingDisposed = true;
    this.hoverSampling?.dispose(); this.pendingHoverCell = null;
    const attachedControllers = [
      ['construction gizmo', this.constructionGizmo],
      ['construction palette', this.constructionPalette],
    ];
    this.constructionGizmo = null;
    this.constructionPalette = null;
    for (const [label, resource] of attachedControllers) {
      try {
        resource?.dispose?.();
      } catch (error) {
        console.error(`Unable to dispose ${label}.`, error);
      }
    }
    this.listeners.clear();
    this.mapListeners.clear();
    this.hoverListeners.clear();
    this.noticeListeners.clear();
    super.dispose();
  }

  validateLoadedObjectSurfaces() {
    for (const object of this.objectMap.list()) {
      const validation = this.validateObjectPlacement({
        definitionKey: object.definitionKey,
        x: object.x,
        z: object.z,
        rotation: object.rotation,
        ignoreObjectId: object.id,
      });
      if (!validation.valid) {
        throw new Error(`Object ${object.id} has invalid terrain support: ${validation.reason}`);
      }
    }
  }
}
