import { worldToPartitionCell, partitionCellKey, partitionCellBounds } from '../../../world-partition/CellRecord.js';
import { settlementCellPublication } from '../../../world-partition/providers/SettlementCellPublication.js';

export function flightPose(start, step, settings, cellSize) {
  const half = settings.stepsPerLeg;
  const progress = step <= half ? step / half : (2 * half - step) / half;
  const distance = progress * settings.distanceCells * cellSize;
  const yaw = start.yaw + (step > half ? Math.PI : 0);
  return { x: start.x - Math.sin(start.yaw) * distance,
    z: start.z - Math.cos(start.yaw) * distance, yaw, pitch: settings.pitch };
}

export function continuityTransition(previous, current) {
  if (!previous || previous.key !== current.key) return [];
  const events = [];
  if (previous.terrain === true && current.terrain === false) events.push('terrain-publication-loss');
  if (previous.trees === true && current.trees === false) events.push('tree-publication-loss');
  if (previous.settlements && current.settlements) {
    for (const [id, visible] of Object.entries(previous.settlements)) {
      if (visible && current.settlements[id] === false) events.push('settlement-publication-loss:' + id);
    }
  }
  return events;
}

function focusEvidence(editor, key, cx, cz, cellSize, inspectSettlements) {
  const terrain = editor.terrainView;
  const tree = editor.stylizedSurface.treeView;
  const record = tree?.cellPublication?.cells.get(key);
  // Missing records may be legitimate culling; report candidates, not pixel-level defects.
  const trees = record ? Boolean(record.manifest.length && record.representations.length)
    : tree?.cellPublication ? false : null;
  const evidence = { key, trees, terrain: terrain.slots.some(slot =>
    slot.activeDescriptor?.key === key && slot.mesh?.visible && slot.page), settlements: null };
  if (inspectSettlements) {
    const cell = { key, cx, cz, bounds: partitionCellBounds(cx, cz, cellSize) };
    const result = settlementCellPublication(editor.settlementView, cell);
    if (result.reason === 'settlement-representation-evidence') {
      evidence.settlements = Object.fromEntries(result.settlements.map(item => [item.id, item.representation !== 'pending']));
    }
  }
  return evidence;
}

/** Advance a canonical route once per successful rendered frame, without repeated cuts. */
export class WorldPartitionFlight {
  constructor(editor, start, settings) {
    Object.assign(this, { editor, start, settings });
    this.cellSize = editor.terrainView.worldStore.chunkSize * editor.terrainView.worldStore.tileSize;
    this.step = 0;
    this.chunks = new Set();
    this.events = [];
    this.eventCounts = {};
    this.missingTerrainFrames = 0;
    this.maxMissingTerrainRun = 0;
    this.missingRun = 0;
    this.finished = new Promise((resolve, reject) => { this.resolve = resolve; this.reject = reject; });
  }

  beforeMovement() {
    if (this.done) return;
    const { viewModeController: view, terrainView: terrain } = this.editor;
    if (view.mode !== 'fly' || view.cameraOverride) {
      this.stop(new Error('Streaming flight lost free-flight mode.'));
      return;
    }
    const pose = flightPose(this.start, this.step, this.settings, this.cellSize);
    const render = terrain.floatingOrigin.toRender(pose.x, pose.z);
    const camera = view.freeFly.camera;
    view.freeFly.keys.clear();
    camera.position.set(render.x, terrain.getWorldHeight(render.x, render.z) + this.settings.heightAboveGround, render.z);
    camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ');
    view.freeFly.euler.copy(camera.rotation);
    camera.updateMatrixWorld();
    this.expected = pose;
  }

  afterFrame(timestamp) {
    if (this.done || !this.expected) return;
    const { terrainView: terrain, viewModeController: view } = this.editor;
    const camera = view.camera;
    const position = terrain.floatingOrigin.toCanonical(camera.position.x, camera.position.z);
    if (Math.hypot(position.x - this.expected.x, position.z - this.expected.z) > .05) {
      this.stop(new Error('Canonical flight route drifted.'));
      return;
    }
    const { cx, cz } = worldToPartitionCell(position.x, position.z, this.cellSize);
    const key = partitionCellKey(cx, cz);
    this.chunks.add(key);
    const inspect = this.step % this.settings.settlementSampleFrames === 0;
    const evidence = focusEvidence(this.editor, key, cx, cz, this.cellSize, inspect);
    if (!evidence.terrain) {
      this.missingTerrainFrames++;
      this.maxMissingTerrainRun = Math.max(this.maxMissingTerrainRun, ++this.missingRun);
    } else this.missingRun = 0;
    const events = continuityTransition(this.previous, evidence);
    if (inspect) {
      events.push(...continuityTransition(this.previousSettlement, evidence).filter(event => event.startsWith('settlement')));
      this.previousSettlement = evidence;
    }
    for (const event of new Set(events)) {
      this.eventCounts[event] = (this.eventCounts[event] ?? 0) + 1;
      if (this.events.length < this.settings.maxEvents) this.events.push({ event, step: this.step, timestamp, position, key });
    }
    this.previous = evidence;
    if (this.step++ >= this.settings.stepsPerLeg * 2) this.stop();
  }

  stop(error = null) {
    if (this.done) return;
    this.done = true;
    if (error) this.reject(error);
    else this.resolve({ renderedSteps: this.step, distance: 2 * this.settings.distanceCells * this.cellSize,
      chunks: [...this.chunks], missingTerrainFrames: this.missingTerrainFrames,
      maxMissingTerrainRun: this.maxMissingTerrainRun, eventCounts: this.eventCounts, events: this.events });
  }
}
