import { ConstructionDrawingControls } from './construction/ui/ConstructionDrawingControls.js';
import { promptAzgaarImportOptions } from './import/promptAzgaarImportOptions.js';
import { exportMap, importJson, importMap, loadFromBrowser, saveToBrowser } from './storage.js';
import { formatBytes } from './ui/loadingSources.js';
import { escapeHtml } from './ui/markup.js';
import { NATURAL_EDITOR_UI_CONFIG } from './ui/NaturalEditorUiConfig.generated.js';
import { BiomeAssetPanel } from './ui/panels/BiomeAssetPanel.js';
import { editorShellMarkup } from './ui/panels/editorShellMarkup.js';
import {
  constructionCard,
  countText,
  objectCard,
  placementText,
  streamingText,
  toolText,
} from './ui/panels/editorStatusText.js';
import { GodRaysPanel } from './ui/panels/GodRaysPanel.js';
import { GrassPanel } from './ui/panels/GrassPanel.js';
import { MinimapPanel, minimapCellsFor } from './ui/panels/MinimapPanel.js';
import { ObjectPalette } from './ui/panels/ObjectPalette.js';
import { elementByRole, markActive, onButton, onFilePicked } from './ui/panels/panelElements.js';
import { SceneLoading } from './ui/panels/SceneLoading.js';
import { SceneSettingsPanel } from './ui/panels/SceneSettingsPanel.js';

const TOAST_MS = 2600;
/** Page buttons that run a shared editor command, by their `data-action`. */
const EDIT_ACTION_COMMANDS = Object.freeze({
  undo: 'edit.undo', redo: 'edit.redo', 'rotate-placement': 'object.rotate-placement',
  'move-selected': 'object.move', 'rotate-selected': 'object.rotate',
  'duplicate-selected': 'object.duplicate', 'delete-selected': 'object.delete',
  'delete-construction': 'construction.delete', save: 'file.save', load: 'file.load',
  export: 'file.export', import: 'file.import', new: 'file.clear', camera: 'view.reset-camera',
});
/** Buttons that grey out whenever their command cannot run. */
const STATEFUL_ACTIONS = Object.freeze([
  'undo', 'redo', 'move-selected', 'rotate-selected', 'duplicate-selected',
  'delete-selected', 'delete-construction',
]);

/**
 * The editor page: it builds the markup, owns one object per panel, and keeps
 * the tool rows, status bar and world actions in step with the controller.
 */
export class EditorUi {
  constructor({ root, config, tileCatalog, tileMap, heightField, objectCatalog, objectMap }) {
    this.root = root;
    this.config = config;
    this.baseTileCatalog = [...tileCatalog];
    this.tileCatalog = [...tileCatalog];
    this.tileMap = tileMap;
    this.objectMap = objectMap;
    this.controller = null;
    this.commands = null;
    this.workshop = null;
    this.toastTimer = null;
    /** Called after a browser save lands; the startup menu keeps its record with it. */
    this.onSaved = null;

    const minimapCells = minimapCellsFor(config);
    root.innerHTML = editorShellMarkup({ config, minimapCells });
    this.findElements();

    const notify = (message, isError) => this.showToast(message, isError);
    this.sceneLoading = new SceneLoading();
    this.objects = new ObjectPalette({ root, catalog: objectCatalog });
    this.grass = new GrassPanel({ root, notify });
    this.godRays = new GodRaysPanel({
      root,
      postProcessingDefaults: config.stylizedSurface?.postProcessing,
      onTechniqueChange: () => this.controller?.emitState(),
    });
    this.biomeAssets = new BiomeAssetPanel({
      root,
      tiles: this.tileCatalog,
      selectedTileId: config.stylizedSurface?.rocks?.tileIds?.[0] ?? tileCatalog[0]?.id ?? 0,
      storageKey: `${config.storage.key}:biome-assets`,
      notify,
    });
    this.sceneSettings = new SceneSettingsPanel({
      root,
      sceneLoading: this.sceneLoading,
      notify,
      confirmReload: (action) => this.confirmSceneReload(action),
      getSelectedTileId: () => this.biomeAssets.selectedTileId,
    });
    this.minimap = new MinimapPanel({
      root,
      cells: minimapCells,
      tileMap,
      heightField,
      objectMap,
      getObjectDefinition: (key) => this.objects.byKey.get(key),
    });
    this.actions = {
      save: () => this.saveWorld(),
      load: () => this.loadSavedWorld(),
      export: () => this.exportWorld(),
      import: () => this.fileInput.click(),
      new: () => this.clearWorld(),
      camera: () => this.controller.resetCamera(),
      ...this.sceneSettings.actions,
      ...this.biomeAssets.actions,
    };

    this.renderTileButtons();
    this.renderBrushButtons();
  }

  findElements() {
    const byRole = (role) => elementByRole(this.root, role);
    this.viewport = byRole('viewport');
    this.toolRow = byRole('tool-row');
    this.settingsPanel = this.root.querySelector('[data-panel="settings"]');
    this.fileInput = byRole('file-input');
    this.toast = byRole('toast');

    this.terrainModeRow = byRole('terrain-mode-row');
    this.tileTools = byRole('tile-tools');
    this.palette = byRole('tile-palette');
    this.brushRow = byRole('brush-row');

    this.constructionModeRow = byRole('construction-mode-row');
    this.constructionHeight = byRole('construction-height');
    this.constructionThickness = byRole('construction-thickness');
    this.constructionTotal = byRole('construction-total');
    this.selectedConstruction = byRole('selected-construction');
    this.selectedObject = byRole('selected-object');
    this.placementInfo = byRole('placement-info');

    this.streamingStatus = byRole('streaming-status');
    this.objectCount = byRole('object-count');
    this.constructionCount = byRole('construction-count');
    this.coordinates = byRole('coordinates');
    this.hoverHeight = byRole('hover-height');
    this.hoverTile = byRole('hover-tile');
    this.hoverObject = byRole('hover-object');
    this.selection = byRole('selection');
  }

  attachWorkshop(workshop) {
    this.workshop = workshop;
  }

  /**
   * Applying a world look reloads the page, because asset variants are resolved
   * into the editor config at boot. Adding a GLB reads like a small additive
   * action, so warn before it takes unsaved terrain, objects and constructions
   * with it.
   */
  confirmSceneReload(action) {
    if (!this.controller?.getState().canUndo) return true;
    return window.confirm(
      `${action} reloads the scene and discards unsaved world edits.`
      + ' Save the world first if you want to keep them. Continue?',
    );
  }

  setProceduralObjectDefinitions(definitions) {
    this.objects.setExtraDefinitions(definitions);
  }

  bind(controller) {
    this.constructionDrawingControls?.dispose();
    this.constructionDrawingControls = new ConstructionDrawingControls(this.viewport, controller);
    this.controller = controller;
    this.commands = controller.commands;
    this.registerCommands();
    this.bindToolRows();
    this.grass.bind(this.settingsPanel);
    this.godRays.bind(this.settingsPanel);
    this.biomeAssets.bind();
    this.objects.bind(this.commands);
    this.sceneSettings.bind();
    onButton(this.root, 'action', (action) => {
      const command = EDIT_ACTION_COMMANDS[action];
      if (command) this.commands.execute(command);
      else this.handleAction(action);
    });
    onFilePicked(this.fileInput, (file) => this.importMapFile(file));

    controller.subscribe((state) => this.renderState(state));
    controller.subscribeHover((hover) => this.renderHover(hover));
    controller.subscribeNotice(({ message, isError }) => this.showToast(message, isError));
    this.minimap.bind(controller);
  }

  bindToolRows() {
    const { commands, controller } = this;
    onButton(this.toolRow, 'tool', (tool) => commands.execute(`tool.${tool}`));
    onButton(this.terrainModeRow, 'terrainMode', (mode) => commands.execute(`terrain.${mode}`));
    onButton(this.constructionModeRow, 'constructionMode', (mode) => commands.execute(`construction.${mode}`));
    onButton(this.palette, 'tileId', (id) => commands.execute('terrain.tile', Number(id)));
    onButton(this.brushRow, 'brushSize', (size) => commands.execute('terrain.brush', Number(size)));
    const updateConstructionDimensions = () => controller.setConstructionDimensions({
      height: Number(this.constructionHeight.value),
      thickness: Number(this.constructionThickness.value),
    });
    this.constructionHeight.addEventListener('change', updateConstructionDimensions);
    this.constructionThickness.addEventListener('change', updateConstructionDimensions);
  }

  registerCommands() {
    const enabled = () => !this.controller.isWorldInputBlocked();
    for (const [action, label] of Object.entries({
      save: 'Save world', load: 'Load browser save', export: 'Export world JSON',
      import: 'Import local map', new: 'Clear world edits', camera: 'Reset camera',
    })) {
      this.commands.register(EDIT_ACTION_COMMANDS[action], label, () => this.handleAction(action), { enabled });
    }
    this.commands.register('tool.workshop', 'Open Asset Workshop', () => this.workshop.open(), {
      enabled: () => enabled() && Boolean(this.workshop),
    });
    this.commands.register('object.category', '', ({ category, clearSearch }) => {
      this.objects.showCategory(category, { clearSearch });
      this.controller.emitState();
    });
    for (const action of [...NATURAL_EDITOR_UI_CONFIG.primaryTools, ...NATURAL_EDITOR_UI_CONFIG.buildActions]) {
      if (!action.objectCategory) continue;
      this.commands.register(`asset.${action.id}`, action.id === 'nature' ? 'Vegetation' : action.label, () => {
        this.commands.execute('tool.object');
        if (this.controller.tool === 'object') {
          this.commands.execute('object.category', { category: action.objectCategory, clearSearch: true });
        }
      }, { enabled });
    }
    this.commands.register('selection.scene', '', (entity) => this.controller.selectSceneEntity(entity), { enabled });
  }

  syncCommandButtons() {
    for (const action of STATEFUL_ACTIONS) {
      const command = this.commands.get(EDIT_ACTION_COMMANDS[action]);
      for (const button of this.root.querySelectorAll(`[data-action="${action}"]`)) {
        button.disabled = !command.enabled();
      }
    }
  }

  renderTileButtons() {
    this.palette.innerHTML = this.tileCatalog.map((tile) => `
      <button class="tile-button" type="button" data-tile-id="${tile.id}" title="${escapeHtml(tile.label)}">
        <span class="tile-button__swatch" style="background:${escapeHtml(tile.color)}"></span>
        <span class="tile-button__label">${escapeHtml(tile.icon)} ${escapeHtml(tile.label)}</span>
        <span class="tile-button__shortcut">${escapeHtml(tile.shortcut)}</span>
      </button>
    `).join('');
  }

  renderBrushButtons() {
    const sizes = this.config.brush.sizes;
    const largest = Math.max(...sizes);
    // Dot diameter grows with the brush, from 4 px for the smallest to 18 px for the largest.
    this.brushRow.innerHTML = sizes.map((size) => `
      <button class="brush-button" type="button" data-brush-size="${size}" aria-label="Brush size ${size}"
        title="${size} × ${size}"><span class="brush-dot" style="--brush-dot:${(4 + 14 * Math.sqrt(size / largest)).toFixed(1)}px"></span></button>
    `).join('');
  }

  syncImportedBiomeTiles(document) {
    const tiles = new Map(this.baseTileCatalog.map(tile => [tile.id, tile]));
    for (const biome of document.world?.baseTerrain?.biomes ?? []) {
      const base = tiles.get(biome.tileId);
      tiles.set(biome.tileId, {
        ...base,
        id: biome.tileId,
        key: biome.key,
        label: biome.name,
        shortcut: base?.shortcut ?? '',
        color: biome.color,
        icon: biome.icon,
        terrainClass: biome.terrainClass,
      });
    }
    this.tileCatalog = [...tiles.values()];
    this.renderTileButtons();
    this.biomeAssets.setTiles(this.tileCatalog);
  }

  renderState(state) {
    const objectDefinition = this.objects.byKey.get(state.selectedObjectKey)
      ?? this.objects.catalog[0];
    this.renderToolPanels(state);
    this.renderConstructionPanel(state);
    this.syncCommandButtons();
    this.objectCount.textContent = countText(state.objectCount, 'object');
    this.constructionCount.textContent = countText(state.constructionCount, 'construction');
    this.placementInfo.textContent = placementText(objectDefinition, state.objectRotation);
    this.selection.textContent = toolText(state, {
      tile: this.tileMap.getTileDefinition(state.selectedTileId),
      objectDefinition,
      godRays: this.godRays.describe(),
    });
    this.renderSelectedObject(state);
  }

  renderToolPanels(state) {
    markActive(this.toolRow, 'tool', state.tool);
    for (const panel of this.root.querySelectorAll('[data-panel]')) {
      panel.hidden = panel.dataset.panel !== state.tool;
    }
    markActive(this.terrainModeRow, 'terrainMode', state.terrainMode);
    this.tileTools.hidden = state.terrainMode !== 'paint';
    markActive(this.palette, 'tileId', state.selectedTileId);
    markActive(this.brushRow, 'brushSize', state.brushSize);
    this.objects.select(state.selectedObjectKey);
  }

  renderConstructionPanel(state) {
    markActive(this.constructionModeRow, 'constructionMode', state.constructionMode);
    // Matching a wall also changes the brush dimensions; keep the controls honest.
    if (document.activeElement !== this.constructionHeight) {
      this.constructionHeight.value = state.constructionHeight;
    }
    if (document.activeElement !== this.constructionThickness) {
      this.constructionThickness.value = state.constructionThickness;
    }
    this.constructionTotal.textContent = `${state.constructionCount}`;
    this.selectedConstruction.innerHTML = state.selectedConstruction
      ? constructionCard(state.selectedConstruction)
      : 'No live construction selected.';
  }

  renderSelectedObject({ selectedObject, isMovingSelected }) {
    this.selectedObject.innerHTML = selectedObject
      ? objectCard(selectedObject, this.objects.byKey.get(selectedObject.definitionKey), isMovingSelected)
      : 'Click a placed object.';
  }

  renderHover(hover) {
    if (!hover) {
      this.coordinates.textContent = 'Cell —';
      this.hoverHeight.textContent = 'Height —';
      this.hoverTile.textContent = 'Tile —';
      this.hoverObject.textContent = 'Object —';
      return;
    }
    this.coordinates.textContent = `Cell ${hover.x}, ${hover.z}`;
    this.hoverHeight.textContent = `Height ${hover.height.toFixed(2)}`;
    this.hoverTile.textContent = hover.tile?.label ?? 'Unknown';
    this.hoverObject.textContent = hover.objectDefinition?.label ?? 'Object —';
  }

  renderStreamingStatus(status) {
    if (!status) return;
    this.streamingStatus.textContent = streamingText(status);
    this.minimap.follow(this.controller?.getFocusCell?.());
  }

  /** Run a page button's work, and report a failure as a toast. */
  async handleAction(action) {
    try {
      await this.actions[action]?.();
    } catch (error) {
      this.sceneLoading.failReload(error);
      this.showToast(error.message, true);
    }
  }

  async saveWorld() {
    await saveToBrowser(this.config.storage.key, this.controller.toDocument());
    this.onSaved?.();
    this.showToast('World saved in this browser.');
  }

  async loadSavedWorld() {
    const steps = [
      { id: 'read', label: 'Reading the browser save' },
      { id: 'apply', label: 'Rebuilding terrain' },
    ];
    const saved = await this.sceneLoading.run({ title: 'Loading browser save', steps }, async (session) => {
      session?.start('read');
      const document = await loadFromBrowser(this.config.storage.key);
      if (!document) return null;
      session?.start('apply');
      await this.controller.loadDocument(document, { loadReason: 'SAVE_RESTORED' });
      this.syncImportedBiomeTiles(document);
      return document;
    });
    this.showToast(saved ? 'Browser save loaded.' : 'No browser save exists yet.');
  }

  async exportWorld() {
    await exportMap(this.controller.toDocument());
    this.showToast('Sparse world exported as JSON.');
  }

  clearWorld() {
    if (!window.confirm('Clear all terrain overrides, voxel stamps, and placed objects?')) return;
    this.controller.clearWorld();
    this.showToast('World edits cleared. Procedural terrain remains.');
  }

  /** Imports a map file (an Azgaar full JSON export or a world save): the File menu and the startup menu. */
  async importMapFile(file) {
    try {
      // Unlike a URL load this path owns each stage, so the steps are reported as
      // they actually happen. Reading and parsing a multi-megabyte Azgaar export
      // is a real wait of its own before the import even starts.
      await this.sceneLoading.run(
        {
          title: 'Importing world',
          steps: [
            { id: 'read', label: 'Reading and parsing the file' },
            { id: 'import', label: 'Importing world and rebuilding terrain' },
            { id: 'apply', label: 'Updating tiles and minimap' },
            { id: 'stream', label: 'Streaming chunks into view' },
          ],
          detail: `${file.name} · ${formatBytes(file.size)}`,
        },
        async (session) => {
          if (this.sceneSettings.runtime) await this.importThroughRuntime(file, session);
          else await this.importDirectly(file, session);
          await this.sceneLoading.settleStreaming(session, 'stream');
        },
      );
      this.showToast('World imported.');
    } catch (error) {
      this.showToast(error.message, true);
    }
  }

  /** The settings runtime applies the map itself, and remembers it for presets. */
  async importThroughRuntime(file, session) {
    session?.start('read');
    const parsed = await importJson(file);
    session?.start('import');
    await this.sceneSettings.runtime.loadEmbeddedMap(parsed, file.name);
    session?.start('apply');
  }

  async importDirectly(file, session) {
    session?.start('read');
    session?.start('import');
    const document = await importMap(file, {
      config: this.config,
      resolveAzgaarOptions: promptAzgaarImportOptions,
    });
    session?.start('apply');
    await this.controller.loadDocument(document, {
      preserveInventory: true,
      loadReason: 'WORLD_IMPORTED',
    });
    this.syncImportedBiomeTiles(document);
    this.minimap.recenter(this.controller.getFocusCell?.());
  }

  showToast(message, isError = false) {
    window.clearTimeout(this.toastTimer);
    this.toast.textContent = message;
    this.toast.style.borderColor = isError ? '#a95a5a' : '';
    this.toast.classList.add('is-visible');
    this.toastTimer = window.setTimeout(() => {
      this.toast.classList.remove('is-visible');
    }, TOAST_MS);
  }

  dispose() {
    this.minimap.dispose();
    this.godRays.dispose();
    this.constructionDrawingControls?.dispose();
  }
}
