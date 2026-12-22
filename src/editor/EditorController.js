import {
  MAX_HISTORY_ENTRIES,
  PAINT_INTERVAL_MS,
  PRIMARY_POINTER_BUTTON,
  TERRAIN_PREVIEW_COLORS,
  VALID_EDITOR_TOOLS,
  VALID_TERRAIN_MODES,
} from './constants.js';
import { notifyListeners } from './notifyListeners.js';
import { mergePatchIntoStroke, patchFromStroke } from './TerrainStroke.js';
import { createWorldCommands, editorShortcut } from './ui/commands/EditorCommands.js';
import { executeConstructionCommand } from './construction/ConstructionCommands.js';
import { TOP_RADIUS_DEFAULT } from './construction/masonry/WallTopEdit.js';
import {
  createConstructionDraft,
  drawingLookFromRecord,
} from './construction/ConstructionDrawingLook.js';
import { CONSTRUCTION_DRAW_SHAPES } from './construction/ConstructionDrawingPath.js';
import { ConstructionEditAudio } from './construction/ConstructionEditAudio.js';
import { deleteSelectedAnchor } from './construction/gestures/AnchorGesture.js';
import {
  beginConstructionGesture,
  finishConstructionGesture,
  moveConstructionGesture,
  openPaletteAtPointer,
} from './construction/gestures/ConstructionPointer.js';
import {
  commitPendingTopEdit,
  handleWallTopKey,
  setWallTopStyle,
  trackHoveredArc,
} from './construction/gestures/WallTopGesture.js';

const SECONDARY_POINTER_BUTTON = 2;
/**
 * Tap-versus-drag thresholds for the right button, mirroring
 * `POINTER_SELECT_DISTANCE` in the workshop material controller.
 */
const POINTER_TAP_DISTANCE = 6;
const POINTER_TAP_MS = 400;

/** DOM event to the `boundHandlers` entry that answers it. */
const CANVAS_EVENTS = Object.freeze([
  ['pointerdown', 'pointerDown'],
  ['pointermove', 'pointerMove'],
  ['pointerup', 'pointerUp'],
  ['pointercancel', 'pointerUp'],
  ['pointerleave', 'pointerLeave'],
  ['contextmenu', 'contextMenu'],
]);
const WINDOW_EVENTS = Object.freeze([
  ['keydown', 'keyDown'],
  ['keyup', 'keyUp'],
]);

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function notifyConstructionAudio(audio, action, ...args) {
  try {
    audio?.[action](...args);
  } catch (error) {
    console.error('Construction history audio failed.', error);
  }
}

/**
 * The editor's tools, selection and undo history over an authored world.
 *
 * What a wall-tool gesture does lives in `construction/gestures/`; the state
 * those gestures share is kept here, where the menus, the escape stack and the
 * natural-editor layer read it too. Documents, voxel stamps and environment
 * looks belong to `TerrainAwareEditorController`.
 */
export class EditorController {
  constructor({
    tileMap,
    heightField,
    objectMap,
    terrainView,
    objectView,
    editorCamera,
    objectCatalog,
    brushSizes,
    defaultBrushSize,
    terrainConfig,
    constructionStore = null,
    constructionMaterialStore = null,
    constructionView = null,
    worldInputBlockedProvider = null,
  }) {
    this.tileMap = tileMap;
    this.heightField = heightField;
    this.objectMap = objectMap;
    this.terrainView = terrainView;
    this.objectView = objectView;
    this.editorCamera = editorCamera;
    this.objectCatalog = objectCatalog;
    this.brushSizes = brushSizes;
    this.terrainConfig = terrainConfig;
    this.constructionStore = constructionStore;
    this.constructionMaterialStore = constructionMaterialStore;
    this.constructionView = constructionView;
    this.worldInputBlockedProvider = worldInputBlockedProvider;
    /**
     * Set by the composition root to `() => viewModeController.camera`.
     *
     * Every picker already takes a camera argument, so routing them through
     * this getter is the whole of what editing from the player's first-person
     * camera requires — the orbit camera was only ever hardcoded because there
     * was nothing else to point at.
     */
    this.cameraProvider = null;
    /** Set by the composition root; the right button falls back to orbit only. */
    this.constructionPalette = null;
    this.constructionGizmo = null;
    /** `() => boolean` — true while paused for editing inside player mode. */
    this.playerEditingProvider = null;
    /**
     * `() => boolean` — true only in orbit edit. Spawn pick and walk keep the
     * terrain/object brush tool selected so returning to orbit restores it, but
     * must not leave (or revive) the translucent brush ghost on the ground.
     */
    this.editPreviewsAllowedProvider = null;
    this.rightPointerStart = null;
    this.tool = 'terrain';
    this.terrainMode = 'paint';
    this.selectedTileId = 4;
    this.selectedObjectKey = objectCatalog[0].key;
    this.objectRotation = 0;
    this.selectedObjectId = null;
    this.selectedConstructionId = null;
    this.constructionMode = 'draw';
    this.constructionShape = 'freehand';
    this.constructionAudio = new ConstructionEditAudio();
    this.constructionHeight = 3.5;
    this.constructionThickness = 0.8;
    this.constructionDrawingLook = null;
    this.constructionStroke = null;
    this.constructionDrawing = false;
    this.constructionAnchorDrag = null;
    /** The node under edit, so Delete removes a node rather than the wall. */
    this.selectedAnchorId = null;
    /** True while an Alt-drag is carving rather than drawing. */
    this.constructionCutStroke = false;
    /**
     * What the next cut carves, set from the openings grid.
     *
     * `resolveCutStroke` decides *where* openings land and whether a stroke made
     * an arch or a span — that is geometry and stays its job. These are the
     * properties it has no way to infer, and which used to be hardcoded at the
     * call site: every cut came out a round, dressed opening silled at grade, so
     * a window was not carvable at all.
     */
    this.constructionOpening = { kind: null, profile: 'round', dressed: true };
    /**
     * Explicit step and grid snapping for the wall tool.
     *
     * Ctrl means "suppress snapping" everywhere here, so it cannot also be what
     * switches quantisation *on*: that is this toggle, and it starts off because
     * free placement is the default the plan advertises.
     */
    this.constructionStepSnap = false;
    /** Lets a menu arm a cut for pointers that cannot hold Alt. */
    this.constructionCutArmed = false;
    /** `{ constructionId, s }` under the pointer, for the raise/lower gesture. */
    this.hoveredArc = null;
    this.constructionTopRadius = TOP_RADIUS_DEFAULT;
    /**
     * A held arrow key must not make forty history entries, so raise/lower
     * accumulates here and commits one command once the burst settles.
     */
    this.pendingTopEdit = null;
    this.pendingTopEditTimer = null;
    this.movingObjectId = null;
    this.brushSize = brushSizes.includes(defaultBrushSize) ? defaultBrushSize : brushSizes[0];
    this.undoStack = [];
    this.redoStack = [];
    this.stroke = null;
    this.strokeKind = null;
    this.painting = false;
    this.spacePressed = false;
    this.hoveredCell = null;
    this.lastPaintKey = null;
    this.lastPaintAt = 0;
    this.listeners = new Set();
    this.mapListeners = new Set();
    this.hoverListeners = new Set();
    this.noticeListeners = new Set();
    this.commands = createWorldCommands(this);

    this.canvas = terrainView.renderer.domElement;
    this.boundHandlers = {
      pointerDown: (event) => this.onPointerDown(event),
      pointerMove: (event) => this.onPointerMove(event),
      pointerUp: (event) => this.onPointerUp(event),
      pointerLeave: () => this.onPointerLeave(),
      contextMenu: (event) => event.preventDefault(),
      keyDown: (event) => this.onKeyDown(event),
      keyUp: (event) => this.onKeyUp(event),
    };

    for (const [type, handler] of CANVAS_EVENTS) {
      this.canvas.addEventListener(type, this.boundHandlers[handler]);
    }
    for (const [type, handler] of WINDOW_EVENTS) {
      window.addEventListener(type, this.boundHandlers[handler]);
    }
  }

  get activeCamera() {
    return this.cameraProvider?.() ?? this.editorCamera.camera;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    listener(this.getState());
    return () => this.listeners.delete(listener);
  }

  subscribeMap(listener) {
    this.mapListeners.add(listener);
    return () => this.mapListeners.delete(listener);
  }

  subscribeHover(listener) {
    this.hoverListeners.add(listener);
    return () => this.hoverListeners.delete(listener);
  }

  subscribeNotice(listener) {
    this.noticeListeners.add(listener);
    return () => this.noticeListeners.delete(listener);
  }

  getState() {
    const selectedObject = this.selectedObjectId
      ? this.objectMap.getById(this.selectedObjectId)
      : null;
    return {
      tool: this.tool,
      terrainMode: this.terrainMode,
      selectedTileId: this.selectedTileId,
      selectedObjectKey: this.selectedObjectKey,
      objectRotation: this.objectRotation,
      selectedObject,
      isMovingSelected: this.movingObjectId !== null,
      objectCount: this.objectMap.size,
      constructionCount: this.constructionStore?.size ?? 0,
      constructionMode: this.constructionMode,
      constructionShape: this.constructionShape,
      constructionHeight: this.constructionHeight,
      constructionThickness: this.constructionThickness,
      constructionStepSnap: this.constructionStepSnap,
      selectedConstruction: this.selectedConstructionId
        ? this.constructionStore?.get(this.selectedConstructionId) ?? null
        : null,
      isDrawingConstruction: this.constructionDrawing,
      isMovingConstructionAnchor: this.constructionAnchorDrag !== null,
      brushSize: this.brushSize,
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
    };
  }

  selectTool(tool) {
    if (!VALID_EDITOR_TOOLS.includes(tool)) {
      return;
    }
    // While paused inside player mode only construction editing is offered.
    // Terrain sculpting needs a rethought brush preview from a grazing
    // first-person view, and object placement needs an elevated-placement
    // story; neither is what in-world wall editing was asked for.
    if (this.playerEditingProvider?.() && tool !== 'construction') {
      this.emitNotice('Only wall building is available while paused in player mode.', true);
      return;
    }
    this.tool = tool;
    if (tool !== 'select') {
      this.setSelectedObject(null);
    }
    if (tool !== 'construction') {
      this.cancelConstructionGesture();
      this.setSelectedConstruction(null);
    }
    this.refreshToolView();
  }

  /** Redraw what follows the active tool, and publish the new state. */
  refreshToolView() {
    this.updatePreviews();
    this.emitState();
  }

  /** Make `tool` active with no object selected. */
  activateTool(tool) {
    this.tool = tool;
    this.setSelectedObject(null);
    this.refreshToolView();
  }

  selectSceneEntity({ kind, id, additive = false }) {
    if (kind === 'object' && this.objectMap.getById(id)) {
      this.selectTool('select');
      if (this.tool !== 'select') return;
      const selection = this.naturalEditorInteractions?.selection;
      if (additive && selection) selection.selectDirect(id, { additive: true });
      else this.setSelectedObject(id);
    } else if (kind === 'construction' && this.constructionStore?.get(id)) {
      this.selectConstructionMode('edit');
      this.setSelectedConstruction(id);
    } else {
      return;
    }
    this.refreshToolView();
  }

  selectTerrainMode(mode) {
    if (!VALID_TERRAIN_MODES.includes(mode)) {
      return;
    }
    this.terrainMode = mode;
    this.activateTool('terrain');
  }

  selectTile(tileId) {
    if (!this.tileMap.getTileDefinition?.(tileId)) {
      return;
    }
    this.selectedTileId = tileId;
    this.terrainMode = 'paint';
    this.activateTool('terrain');
  }

  selectObjectDefinition(definitionKey) {
    if (!this.objectMap.definitionByKey.has(definitionKey)) {
      return;
    }
    this.selectedObjectKey = definitionKey;
    this.activateTool('object');
  }

  selectBrush(brushSize) {
    if (!this.brushSizes.includes(brushSize)) {
      return;
    }
    this.brushSize = brushSize;
    this.refreshToolView();
  }

  selectConstructionMode(mode) {
    if (!['draw', 'edit'].includes(mode) || !this.constructionStore || !this.constructionView) {
      return;
    }
    this.cancelConstructionGesture();
    this.constructionGizmo?.close();
    this.constructionMode = mode;
    if (mode === 'draw') this.setSelectedConstruction(null);
    this.activateTool('construction');
  }

  selectConstructionShape(shape) {
    if (!CONSTRUCTION_DRAW_SHAPES.includes(shape)) return;
    this.constructionShape = shape;
    this.selectConstructionMode('draw');
  }

  setConstructionDimensions({ height, thickness }) {
    if (Number.isFinite(height)) {
      this.constructionHeight = clamp(height, 0.5, 30);
    }
    if (Number.isFinite(thickness)) {
      this.constructionThickness = clamp(thickness, 0.1, 10);
    }
    this.emitState();
  }

  /** Start a new stroke with this wall's appearance and dimensions. */
  drawMatchingConstruction(constructionId) {
    if (!this.constructionStore || !this.constructionView) return false;
    this.flushTopEdit();
    const record = this.constructionStore.get(constructionId);
    if (!record) return false;
    this.constructionDrawingLook = drawingLookFromRecord(record);
    this.constructionHeight = record.top.base;
    this.constructionThickness = record.dimensions.thickness;
    this.constructionPalette?.close();
    this.constructionPalette?.closeInspector();
    this.selectConstructionMode('draw');
    return true;
  }

  setSelectedConstruction(constructionId, anchorId = null) {
    const id = constructionId == null ? null : String(constructionId);
    this.selectedConstructionId = id && this.constructionStore?.get(id) ? id : null;
    this.selectedAnchorId = this.selectedConstructionId && anchorId
      ? String(anchorId)
      : null;
    this.constructionView?.setSelection(this.selectedConstructionId, this.selectedAnchorId);
  }

  /** Run a construction command, commit it to history, and report failures. */
  runConstructionCommand(command) {
    if (!this.constructionStore) return null;
    try {
      const change = executeConstructionCommand(this.constructionStore, command);
      this.commitHistory(change);
      this.emitMap();
      return change;
    } catch (error) {
      this.emitNotice(error.message, true);
      return null;
    }
  }

  /**
   * Choose what the next cut carves. Partial updates only touch what they name,
   * so the grid can set a profile without resetting the chosen kind.
   */
  setConstructionOpening({ kind, profile, dressed } = {}) {
    if (kind !== undefined) this.constructionOpening.kind = kind;
    if (profile !== undefined) this.constructionOpening.profile = profile;
    if (dressed !== undefined) this.constructionOpening.dressed = Boolean(dressed);
    this.emitState();
  }

  /** Arm the next drag to carve rather than draw, as holding Alt would. */
  armConstructionCut(armed = true) {
    this.constructionCutArmed = Boolean(armed);
    this.emitState();
  }

  /**
   * Turn quantised snapping on or off for the wall tool.
   *
   * Covers the step under the height and width handles and the grid an anchor
   * drag may acquire, so the whole tool has one snapping story: off by default,
   * explicitly enabled here, and suppressed for as long as Ctrl is held.
   */
  setConstructionStepSnap(enabled) {
    this.constructionStepSnap = Boolean(enabled);
    this.emitState();
  }

  deleteSelectedConstruction() {
    if (!this.selectedConstructionId || !this.constructionStore) return;
    const constructionId = this.selectedConstructionId;
    this.setSelectedConstruction(null);
    if (!this.runConstructionCommand({ type: 'delete', constructionId })) {
      this.setSelectedConstruction(constructionId);
    }
  }

  rotatePlacement() {
    this.objectRotation = (this.objectRotation + 1) % 4;
    this.refreshToolView();
  }

  rotateSelected() {
    const before = this.selectedObjectId
      ? this.objectMap.getById(this.selectedObjectId)
      : null;
    if (!before) {
      return;
    }

    const after = this.transformObject(before, {
      x: before.x,
      z: before.z,
      rotation: before.rotation + 1,
    });
    if (after) this.commitObjectChange(before, after);
  }

  /** Move or turn an object; reports why and returns null when it cannot. */
  transformObject(object, { x, z, rotation }) {
    const validation = this.validateObjectPlacement({
      definitionKey: object.definitionKey,
      x,
      z,
      rotation,
      ignoreObjectId: object.id,
    });
    if (!validation.valid) {
      this.emitNotice(validation.reason, true);
      return null;
    }
    try {
      return this.objectMap.transform(object.id, { x, z, rotation });
    } catch (error) {
      this.emitNotice(error.message, true);
      return null;
    }
  }

  /** Record an object edit that has already been applied to the map. */
  commitObjectChange(before, after) {
    this.commitHistory({ kind: 'object', before, after });
    this.refreshObjects();
    this.emitMap();
  }

  startMoveSelected() {
    if (!this.selectedObjectId) {
      return;
    }
    this.movingObjectId = this.selectedObjectId;
    this.refreshToolView();
  }

  deleteSelected() {
    if (!this.selectedObjectId) {
      return;
    }
    const before = this.objectMap.remove(this.selectedObjectId);
    if (!before) {
      return;
    }
    this.selectedObjectId = null;
    this.movingObjectId = null;
    this.commitObjectChange(before, null);
  }

  undo() {
    this.stepHistory('undo');
  }

  redo() {
    this.stepHistory('redo');
  }

  stepHistory(direction) {
    // A buffered raise/lower burst has already changed the store but has no
    // history entry yet. Flush it first, or this undo pops the entry before it
    // and the burst then lands on top of the restored state.
    this.flushTopEdit();
    const [source, target] = direction === 'undo'
      ? [this.undoStack, this.redoStack]
      : [this.redoStack, this.undoStack];
    const entry = source.at(-1);
    if (!entry) {
      return;
    }
    // The entry changes stacks only once it has applied, so a failed step can be retried.
    this.applyHistory(entry, direction);
    source.pop();
    target.push(entry);
    notifyConstructionAudio(this.constructionAudio, 'history', entry, direction);
    this.emitMap();
    this.emitState();
  }

  applyHistory(entry, direction) {
    switch (entry.kind) {
      case 'terrain':
        this.tileMap.applyPatch(entry.patch, direction);
        this.terrainView.updatePatch(entry.patch);
        break;
      case 'height':
        this.heightField.applyPatch(entry.patch, direction);
        this.terrainView.updateHeightPatch(entry.patch);
        break;
      case 'object':
        this.objectMap.applyChange(entry, direction);
        this.refreshObjects();
        break;
      case 'construction':
        this.applyConstructionHistory([entry], direction);
        break;
      case 'construction-batch':
        this.applyConstructionHistory(entry.changes, direction);
        break;
      default:
        break;
    }
  }

  /** Replay wall changes in order, or unwind them in reverse, and select the last one touched. */
  applyConstructionHistory(changes, direction) {
    const undoing = direction === 'undo';
    const ordered = undoing ? [...changes].reverse() : changes;
    for (const change of ordered) {
      this.constructionStore?.applyChange(change, direction);
    }
    const last = ordered.at(-1);
    this.setSelectedConstruction((undoing ? last?.before : last?.after)?.id ?? null);
  }

  focusCell(x, z) {
    const world = this.terrainView.cellToWorld(x, z);
    this.editorCamera.focusWorld(world.x, world.z);
  }

  resetCamera() {
    this.editorCamera.reset();
  }

  isWorldInputBlocked() {
    return Boolean(this.worldInputBlockedProvider?.());
  }

  /** Drop in-progress paint/construction gestures when a gameplay overlay opens. */
  cancelBlockedWorldInteraction() {
    if (this.painting) {
      this.painting = false;
      this.stroke = null;
      this.strokeKind = null;
      this.lastPaintKey = null;
    }
    this.cancelConstructionGesture();
    this.movingObjectId = null;
  }

  onPointerDown(event) {
    if (this.isWorldInputBlocked()) {
      return;
    }
    // Right-drag is the only orbit control (EditorCamera binds RIGHT to
    // ROTATE and leaves LEFT null), so a right-click menu has to share the
    // button rather than take it. Record the press and decide on release:
    // a tap opens the palette, a drag orbits. Deliberately no preventDefault —
    // MapControls still needs the event to begin its orbit, and a tap therefore
    // leaks a few pixels of rotation, which is imperceptible and cheaper than
    // snapshotting camera state that would desync with damping.
    if (event.button === SECONDARY_POINTER_BUTTON) {
      this.rightPointerStart = this.tool === 'construction'
        ? { x: event.clientX, y: event.clientY, time: event.timeStamp }
        : null;
      return;
    }
    if (event.button !== PRIMARY_POINTER_BUTTON || this.spacePressed) {
      return;
    }

    event.preventDefault();
    if (this.tool === 'construction' && this.constructionStore && this.constructionView) {
      this.onConstructionPointerDown(event);
      return;
    }
    if (this.tool === 'terrain') {
      this.beginTerrainStroke(event);
      return;
    }
    if (this.tool === 'object') {
      const cell = this.pickCell(event);
      if (cell) {
        this.placeObject(cell);
      }
      return;
    }

    if (this.movingObjectId) {
      const cell = this.pickCell(event);
      if (cell) {
        this.moveSelectedTo(cell);
      }
      return;
    }

    const objectId = this.objectView.pickObject(
      event.clientX,
      event.clientY,
      this.activeCamera,
    );
    this.setSelectedObject(objectId);
    this.emitState();
  }

  pickCell(event) {
    return this.terrainView.pickCell(event.clientX, event.clientY, this.activeCamera);
  }

  beginTerrainStroke(event) {
    this.canvas.setPointerCapture(event.pointerId);
    this.painting = true;
    this.stroke = new Map();
    this.strokeKind = this.terrainMode === 'paint' ? 'terrain' : 'height';
    this.lastPaintKey = null;
    this.editTerrainFromPointer(event, true);
  }

  onPointerMove(event) {
    if (this.isWorldInputBlocked()) {
      if (this.painting || this.constructionDrawing || this.constructionAnchorDrag) {
        this.cancelBlockedWorldInteraction();
      }
      return;
    }
    const cell = this.pickCell(event);
    this.hoveredCell = cell;
    this.updatePreviews();
    this.emitHover(cell);

    if (this.tool === 'construction' && this.constructionView) {
      this.onConstructionPointerMove(event);
      // Only track the hovered arc when no gesture owns the pointer, so a
      // drag cannot retarget the raise/lower keys mid-stroke.
      if (!this.constructionDrawing && !this.constructionAnchorDrag) {
        trackHoveredArc(this, event);
      }
    }

    if (this.painting && !this.spacePressed) {
      this.editTerrainFromPointer(event, false);
    }
  }

  onPointerUp(event) {
    if (event.button === SECONDARY_POINTER_BUTTON) {
      this.onSecondaryPointerUp(event);
      return;
    }
    if (
      event.button === PRIMARY_POINTER_BUTTON
      && (this.constructionDrawing || this.constructionAnchorDrag)
    ) {
      this.onConstructionPointerUp(event);
      return;
    }
    if (event.button !== PRIMARY_POINTER_BUTTON || !this.painting) {
      return;
    }

    this.painting = false;
    this.lastPaintKey = null;
    if (this.canvas.hasPointerCapture(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId);
    }
    this.finishStroke();
  }

  /** A right tap opens the wall palette; anything longer was an orbit. */
  onSecondaryPointerUp(event) {
    const start = this.rightPointerStart;
    this.rightPointerStart = null;
    if (!start) return;
    const travel = Math.hypot(event.clientX - start.x, event.clientY - start.y);
    const elapsed = event.timeStamp - start.time;
    if (travel <= POINTER_TAP_DISTANCE && elapsed <= POINTER_TAP_MS) {
      openPaletteAtPointer(this, event);
    }
  }

  pickCanonicalConstructionPoint(event) {
    const render = this.terrainView.pickWorld(
      event.clientX,
      event.clientY,
      this.activeCamera,
    );
    if (!render) return null;
    // Kept for the snap radius: a screen distance is converted at the depth of
    // the ground under the pointer.
    this.lastConstructionPick = render;
    const canonical = this.terrainView.floatingOrigin
      ? this.terrainView.floatingOrigin.toCanonical(render.x, render.z)
      : render;
    return { x: canonical.x, z: canonical.z };
  }

  /** Delete the selected node, or the whole wall when no node is selected. */
  deleteConstructionSelection() {
    if (!this.selectedConstructionId) return;
    if (!this.selectedAnchorId) {
      this.deleteSelectedConstruction();
      return;
    }
    deleteSelectedAnchor(this);
  }

  onConstructionPointerDown(event) {
    beginConstructionGesture(this, event);
  }

  onConstructionPointerMove(event) {
    moveConstructionGesture(this, event);
  }

  onConstructionPointerUp(event) {
    finishConstructionGesture(this, event);
  }

  /** A wall along `path` in the look and size the tool is set to. */
  constructionDraftRecord(path, id) {
    return createConstructionDraft(path, id, {
      height: this.constructionHeight,
      thickness: this.constructionThickness,
      look: this.constructionDrawingLook,
    });
  }

  cancelConstructionGesture() {
    this.constructionGizmo?.cancelDirectDrag?.();
    this.constructionAudio?.end();
    // Settle any buffered raise/lower first: leaving the store ahead of history
    // across a tool or selection change would strand the edit un-undoable.
    this.flushTopEdit();
    this.constructionDrawing = false;
    this.constructionStroke = null;
    this.constructionAnchorDrag = null;
    this.hoveredArc = null;
    // Disarm here too, not only on pointer-up. Cancelling clears
    // `constructionDrawing`, which is the flag pointer-up checks before
    // disarming — so arming a cut and then switching tool or mode left it armed,
    // and the next ordinary drag silently carved holes instead of drawing.
    this.constructionCutArmed = false;
    this.constructionView?.clearDraft();
  }

  onPointerLeave() {
    if (this.painting) {
      return;
    }
    this.hoveredCell = null;
    this.updatePreviews();
    this.emitHover(null);
  }

  editTerrainFromPointer(event, force) {
    const now = performance.now();
    if (!force && now - this.lastPaintAt < PAINT_INTERVAL_MS) {
      return;
    }

    const cell = this.pickCell(event);
    if (!cell) {
      return;
    }

    const key = `${cell.x}:${cell.z}`;
    if (!force && key === this.lastPaintKey) {
      return;
    }

    const patch = this.terrainMode === 'paint'
      ? this.paintTiles(cell)
      : this.sculptHeight(cell);
    this.lastPaintKey = key;
    this.lastPaintAt = now;

    if (patch.indices.length === 0) {
      return;
    }

    mergePatchIntoStroke(this.stroke, patch);
    if (this.terrainMode === 'paint') {
      this.terrainView.updatePatch(patch);
    } else {
      this.terrainView.updateHeightPatch(patch);
      this.emitHover(cell);
    }
    this.emitMap(false);
  }

  paintTiles(cell) {
    return this.tileMap.paintSquare(
      cell.x,
      cell.z,
      this.brushSize,
      this.selectedTileId,
      (x, z) => this.objectMap.canSetTerrain(x, z, this.selectedTileId),
    );
  }

  sculptHeight(cell) {
    return this.heightField.sculpt({
      centerX: cell.x,
      centerZ: cell.z,
      brushSize: this.brushSize,
      operation: this.terrainMode,
      strength: this.terrainConfig.sculptStrength,
      smoothFactor: this.terrainConfig.smoothFactor,
      minHeight: this.terrainConfig.minHeight,
      maxHeight: this.terrainConfig.maxHeight,
      canEdit: (vertexX, vertexZ) => this.canSculptVertex(vertexX, vertexZ),
    });
  }

  canSculptVertex(vertexX, vertexZ) {
    for (let z = vertexZ - 1; z <= vertexZ; z += 1) {
      for (let x = vertexX - 1; x <= vertexX; x += 1) {
        if (this.tileMap.inBounds(x, z) && this.objectMap.findAt(x, z)) {
          return false;
        }
      }
    }
    return true;
  }

  finishStroke() {
    const { stroke, strokeKind: kind } = this;
    this.stroke = null;
    this.strokeKind = null;
    if (!stroke || stroke.size === 0) {
      return;
    }
    this.commitHistory({ kind, patch: patchFromStroke(stroke) });
    this.emitMap();
  }

  /** Whether an object fits; a world with terrain relief also checks its support. */
  validateObjectPlacement(placement) {
    return this.objectMap.validatePlacement(placement);
  }

  placeObject(cell) {
    const placement = {
      definitionKey: this.selectedObjectKey,
      x: cell.x,
      z: cell.z,
      rotation: this.objectRotation,
    };
    const validation = this.validateObjectPlacement(placement);
    if (!validation.valid) {
      this.emitNotice(validation.reason, true);
      return;
    }

    this.commitObjectChange(null, this.objectMap.place(placement));
  }

  moveSelectedTo(cell) {
    const before = this.movingObjectId
      ? this.objectMap.getById(this.movingObjectId)
      : null;
    if (!before) {
      this.movingObjectId = null;
      return;
    }

    const after = this.transformObject(before, {
      x: cell.x,
      z: cell.z,
      rotation: before.rotation,
    });
    if (!after) return;
    this.movingObjectId = null;
    this.commitObjectChange(before, after);
  }

  /**
   * Turn a settled raise/lower burst into one history entry.
   *
   * Must run before undo/redo: otherwise Ctrl+Z mid-burst would pop the
   * *previous* entry and the buffered edit would then land on top of it.
   */
  flushTopEdit() {
    commitPendingTopEdit(this);
  }

  /** Live material preview while a palette petal is hovered. */
  previewConstructionMaterial(constructionId, presetId) {
    this.constructionView?.setMaterialPreview(constructionId, presetId);
  }

  /** Palette action: discard the profile and keep the wall's mean height. */
  setConstructionTopStyle(style) {
    setWallTopStyle(this, style);
  }

  commitHistory(entry) {
    this.undoStack.push(entry);
    if (this.undoStack.length > MAX_HISTORY_ENTRIES) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    notifyConstructionAudio(this.constructionAudio, 'commit', entry);
    this.emitState();
  }

  onKeyDown(event) {
    if (this.isWorldInputBlocked()) {
      return;
    }
    if (event.defaultPrevented || event.target?.closest?.('input, textarea, select, [contenteditable]')) {
      return;
    }

    if (event.code === 'Space' && !this.spacePressed) {
      if (event.target?.matches?.('button:focus-visible, summary:focus-visible, [role="tree"]')) return;
      event.preventDefault();
      this.spacePressed = true;
      this.editorCamera.setLeftPanEnabled(true);
      return;
    }

    // Build-tool keys are claimed before the shared shortcuts so the wall-top
    // gesture can reuse `[`/`]` without taking them away from the brush in
    // every other tool.
    if (this.tool === 'construction' && handleWallTopKey(this, event)) {
      return;
    }

    const shortcut = editorShortcut(event, this.tool);
    const command = shortcut && this.commands.get(shortcut[0]);
    if (command) {
      if (command.enabled() || command.id.startsWith('edit.')) event.preventDefault();
      this.commands.execute(...shortcut);
      return;
    }

    if (event.key === 'Escape') {
      this.cancelConstructionGesture();
      this.movingObjectId = null;
      this.setSelectedObject(null);
      this.emitState();
    }
  }

  onKeyUp(event) {
    if (event.code !== 'Space') {
      return;
    }
    this.spacePressed = false;
    this.editorCamera.setLeftPanEnabled(false);
  }

  cycleBrush(direction) {
    const currentIndex = this.brushSizes.indexOf(this.brushSize);
    const nextIndex = clamp(currentIndex + direction, 0, this.brushSizes.length - 1);
    this.selectBrush(this.brushSizes[nextIndex]);
  }

  /** Hide terrain/object brush ghosts without changing the active tool. */
  clearHoverPreviews() {
    this.hoveredCell = null;
    this.updatePreviews();
  }

  updatePreviews() {
    const allowed = this.editPreviewsAllowedProvider?.() ?? true;
    if (allowed && this.tool === 'terrain') {
      const color = this.terrainMode === 'paint'
        ? this.tileMap.getTileDefinition(this.selectedTileId).color
        : TERRAIN_PREVIEW_COLORS[this.terrainMode];
      this.terrainView.setPreview(this.hoveredCell, this.brushSize, color);
    } else {
      this.terrainView.setPreview(null);
    }
    this.objectView.setPreview(allowed ? this.objectPreview() : null);
  }

  /** The object a click would put on the hovered cell, or null. */
  objectPreview() {
    if (!this.hoveredCell) return null;
    const { x, z } = this.hoveredCell;
    if (this.tool === 'object') {
      return this.previewPlacement({
        definitionKey: this.selectedObjectKey,
        x,
        z,
        rotation: this.objectRotation,
      });
    }
    if (this.tool === 'select' && this.movingObjectId) {
      const { id, definitionKey, rotation } = this.objectMap.getById(this.movingObjectId);
      return this.previewPlacement({ definitionKey, x, z, rotation }, id);
    }
    return null;
  }

  previewPlacement(placement, ignoreObjectId = null) {
    const { valid } = this.validateObjectPlacement({ ...placement, ignoreObjectId });
    return { ...placement, valid };
  }

  setSelectedObject(objectId) {
    const numericId = objectId === null || objectId === undefined ? null : Number(objectId);
    this.selectedObjectId = numericId && this.objectMap.getById(numericId) ? numericId : null;
    if (!this.selectedObjectId) {
      this.movingObjectId = null;
    }
    this.objectView.setSelection(this.selectedObjectId);
  }

  refreshObjects() {
    if (this.selectedObjectId && !this.objectMap.getById(this.selectedObjectId)) {
      this.selectedObjectId = null;
    }
    this.objectView.refreshAll();
    this.objectView.setSelection(this.selectedObjectId);
    this.refreshToolView();
  }

  emitState() {
    notifyListeners(this.listeners, this.getState(), 'Editor state');
  }

  emitMap(final = true) {
    notifyListeners(this.mapListeners, { final }, 'Editor map');
  }

  emitHover(cell) {
    notifyListeners(this.hoverListeners, cell ? this.describeCell(cell) : null, 'Editor hover');
  }

  /** What stands on and under a cell, for the status bar. */
  describeCell(cell) {
    const tileId = this.tileMap.get(cell.x, cell.z);
    const tile = tileId === null ? null : this.tileMap.getTileDefinition?.(tileId);
    const object = this.objectMap.findAt(cell.x, cell.z);
    const objectDefinition = object ? this.objectMap.getDefinition(object.definitionKey) : null;
    const height = this.heightField.getCellHeight(cell.x, cell.z);
    return { ...cell, height, tile, object, objectDefinition };
  }

  emitNotice(message, isError = false) {
    notifyListeners(this.noticeListeners, { message, isError }, 'Editor notice');
  }

  dispose() {
    clearTimeout(this.pendingTopEditTimer);
    this.pendingTopEditTimer = null;
    for (const [type, handler] of CANVAS_EVENTS) {
      this.canvas.removeEventListener(type, this.boundHandlers[handler]);
    }
    for (const [type, handler] of WINDOW_EVENTS) {
      window.removeEventListener(type, this.boundHandlers[handler]);
    }
  }
}
