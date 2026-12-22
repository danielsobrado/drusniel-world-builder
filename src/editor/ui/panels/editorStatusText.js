/** What the status bar and the selection cards say about the editor's state. */
import { escapeHtml } from '../markup.js';

const TERRAIN_MODE_LABELS = Object.freeze({
  paint: 'Paint',
  raise: 'Raise',
  lower: 'Lower',
  smooth: 'Smooth',
});
const DRAWING_TEXT = Object.freeze({
  circle: 'Drawing round wall',
  line: 'Drawing straight wall',
  freehand: 'Drawing curved wall',
});
const DRAW_HINTS = Object.freeze({
  circle: 'Drag from centre to rim',
  line: 'Drag to draw a straight wall',
  freehand: 'Drag to draw a curved wall',
});

export function countText(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function terrainText({ terrainMode, brushSize }, tile) {
  const subject = terrainMode === 'paint' ? ` ${tile.label}` : '';
  return `${TERRAIN_MODE_LABELS[terrainMode]}${subject} · ${brushSize} × ${brushSize}`;
}

function constructionText(state) {
  const { constructionShape: shape, selectedConstruction: selected } = state;
  if (state.isDrawingConstruction) return DRAWING_TEXT[shape] ?? DRAWING_TEXT.freehand;
  if (state.isMovingConstructionAnchor) return 'Moving curve anchor';
  if (selected) return `${selected.label} · revision ${selected.revision}`;
  if (state.constructionMode === 'draw') return DRAW_HINTS[shape] ?? DRAW_HINTS.freehand;
  return 'Select a wall to edit';
}

function selectionText({ selectedObject, isMovingSelected }) {
  return selectedObject
    ? `${isMovingSelected ? 'Move' : 'Selected'} #${selectedObject.id}`
    : 'Select an object';
}

/** The status bar's account of the active tool. */
export function toolText(state, { tile, objectDefinition, godRays }) {
  switch (state.tool) {
    case 'terrain': return terrainText(state, tile);
    case 'object': return `${objectDefinition.label} · ${state.objectRotation * 90}°`;
    case 'construction': return constructionText(state);
    case 'settings': return godRays;
    default: return selectionText(state);
  }
}

/** The object about to be placed, with its footprint as turned. */
export function placementText({ label, footprint }, rotation) {
  const { width, depth } = footprint;
  const turned = rotation % 2 === 0 ? `${width}×${depth}` : `${depth}×${width}`;
  return `${label} · ${rotation * 90}° · ${turned}`;
}

export function constructionCard({ id, label, path, dimensions }) {
  return `
        <strong>🏰 ${escapeHtml(label)}</strong>
        <span>${escapeHtml(id)}</span>
        <span>${countText(path.segments.length, 'curve segment')}</span>
        <span>${dimensions.height.toFixed(2)} m high · ${dimensions.thickness.toFixed(2)} m thick</span>
      `;
}

export function objectCard(object, { icon, label }, isMoving) {
  return `
      <strong>${escapeHtml(icon)} ${escapeHtml(label)}</strong>
      <span>ID ${object.id}</span>
      <span>Cell ${object.x}, ${object.z}</span>
      <span>Rotation ${object.rotation * 90}°</span>
      ${isMoving ? '<span>Click a valid destination cell.</span>' : ''}
    `;
}

export function streamingText(status) {
  if (status.unavailableReason) return `Terrain streaming paused: ${status.unavailableReason}`;
  const { resident, capacity, loading, origin } = status;
  return `${resident}/${capacity} terrain chunks · ${loading} loading`
    + ` · origin ${Math.round(origin.x)},${Math.round(origin.z)}`;
}
