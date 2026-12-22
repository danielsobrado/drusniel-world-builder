import { executeConstructionCommand } from '../ConstructionCommands.js';
import {
  closestPointOnCubicBezierPath,
  moveCubicBezierAnchor,
  setCubicBezierHandle,
} from '../curve/CubicBezierPath.js';
import {
  GRID_SIZE,
  flattenHandlesAround,
  resolveAnchorSnap,
  snapRadiiFor,
  snappingEnabled,
} from '../curve/CurveSnapping.js';
import { projectedPixelHeight } from '../../stylized/lod/projectedLod.js';
import { assertSimplePath, isSimplePath } from './pathValidity.js';

/**
 * The snapping options an anchor drag runs with.
 *
 * Free placement is the default, so the ground grid is named only when the
 * explicit precision toggle asked for it — it is no longer a step the cascade
 * takes on its own. Ctrl suppresses the grid exactly as it suppresses the
 * anchor, curve and alignment candidates.
 */
export function anchorSnapOptions(stepSnap, event) {
  const enabled = snappingEnabled(event);
  return {
    enabled,
    gridSize: enabled && stepSnap ? GRID_SIZE : null,
  };
}

/** Metres one CSS pixel covers at the last picked ground point, or 0. */
function metresPerPixel(editor) {
  const worldPosition = editor.lastConstructionPick;
  const viewportHeight = editor.canvas?.clientHeight ?? 0;
  if (!worldPosition || !(viewportHeight > 0)) return 0;
  const pixels = projectedPixelHeight({
    camera: editor.activeCamera,
    worldPosition,
    worldHeight: 1,
    viewportHeight,
  });
  return pixels > 0 ? 1 / pixels : 0;
}

/** Every other construction's path, as snap targets. */
function otherConstructionPaths(editor, exceptId) {
  if (!editor.constructionStore) return [];
  return editor.constructionStore.list()
    .filter((record) => record.id !== exceptId && record.path.type === 'cubicBezier')
    .map((record) => ({ constructionId: record.id, path: record.path }));
}

/** Say so when an edit removed a span together with the details standing on it. */
function noticeDroppedDetails(editor, change) {
  if (!(change?.dropped > 0)) return;
  editor.emitNotice(
    `Dropped ${change.dropped} wall detail${change.dropped === 1 ? '' : 's'} on the removed span.`,
  );
}

/** Take hold of an anchor or of one of its tangent handles. */
export function beginAnchorDrag(editor, event, handle) {
  const before = editor.constructionStore.get(handle.constructionId);
  const isTangent = handle.handleKind === 'tangent';
  editor.selectedAnchorId = handle.anchorId;
  editor.constructionView?.setSelection(handle.constructionId, handle.anchorId);
  editor.constructionAnchorDrag = {
    ...handle,
    before,
    candidate: before,
    snap: null,
    handleMode: isTangent ? (event.altKey ? 'corner' : 'smooth') : null,
  };
  editor.canvas.setPointerCapture(event.pointerId);
  editor.constructionAudio?.begin('move', editor.pickCanonicalConstructionPoint(event));
  editor.emitState();
}

/** Draft the wall as it would be if the drag ended with `path`. */
function draftDraggedPath(editor, drag, path, feedback = {}) {
  drag.candidate = {
    ...drag.before,
    revision: drag.before.revision + 1,
    path,
    features: path.features,
  };
  editor.constructionView.setDraft(drag.candidate, {
    constructionId: drag.constructionId,
    valid: isSimplePath(path),
    anchorId: drag.anchorId,
    ...feedback,
  });
}

function moveTangent(editor, drag, point) {
  const anchor = drag.before.path.anchors.find(({ id }) => id === drag.anchorId);
  if (!anchor) return;
  const offset = { x: point.x - anchor.position[0], z: point.z - anchor.position[1] };
  draftDraggedPath(editor, drag, setCubicBezierHandle(
    drag.before.path,
    drag.segmentId,
    drag.which,
    offset,
    { mode: drag.handleMode ?? 'smooth' },
  ));
}

function moveAnchor(editor, drag, event, point) {
  // Snapping is on by default; Left Ctrl suppresses it. Both source
  // descriptions of the reference game reduce to this one rule, and the
  // handles read the same predicate. The grid joins in only when the
  // precision toggle asked for it, because free placement is the default.
  // Radii are screen distances converted at the pointer, and the last
  // target is held until the pointer leaves the wider release radius.
  const snap = resolveAnchorSnap({
    candidate: point,
    path: drag.before.path,
    anchorId: drag.anchorId,
    others: otherConstructionPaths(editor, drag.constructionId),
    ...anchorSnapOptions(editor.constructionStepSnap, event),
    ...snapRadiiFor(metresPerPixel(editor)),
    held: drag.snap ?? null,
  });
  drag.snap = snap;
  const target = snap ? { x: snap.position[0], z: snap.position[1] } : point;
  const moved = moveCubicBezierAnchor(drag.before.path, drag.anchorId, target);
  const path = snap?.flattenHandles ? flattenHandlesAround(moved, drag.anchorId) : moved;
  draftDraggedPath(editor, drag, path, { snapKind: snap?.kind ?? null });
}

export function moveAnchorDrag(editor, event, point) {
  editor.constructionAudio?.move(point);
  const drag = editor.constructionAnchorDrag;
  if (drag.handleKind === 'tangent') moveTangent(editor, drag, point);
  else moveAnchor(editor, drag, event, point);
}

/** The command that makes a finished drag permanent. */
function commandForDrag(drag) {
  const { constructionId, anchorId, segmentId, which, snap } = drag;
  const { path } = drag.candidate;
  if (drag.handleKind === 'tangent') {
    const segment = path.segments.find(({ id }) => id === segmentId);
    const [x, z] = which === 'start' ? segment.startHandle : segment.endHandle;
    return {
      type: 'move_handle',
      constructionId,
      segmentId,
      which,
      offset: { x, z },
      mode: drag.handleMode ?? 'smooth',
    };
  }
  // Dragging one end onto the other closes the loop: the dragged anchor
  // is dropped and the wrap-around segment takes its place, so a circle
  // comes out seamless rather than with a doubled anchor at the seam.
  if (snap?.closesLoop) return { type: 'close_path', constructionId, dropAnchorId: anchorId };
  return {
    type: 'move_anchor',
    constructionId,
    anchorId,
    position: path.anchors.find(({ id }) => id === anchorId).position,
    flattenHandles: snap?.flattenHandles === true,
  };
}

export function finishAnchorDrag(editor) {
  const drag = editor.constructionAnchorDrag;
  editor.constructionAnchorDrag = null;
  editor.constructionView.clearDraft();
  if (drag.candidate !== drag.before) {
    try {
      assertSimplePath(drag.candidate.path);
      const change = executeConstructionCommand(editor.constructionStore, commandForDrag(drag));
      editor.commitHistory(change);
      noticeDroppedDetails(editor, change);
      editor.setSelectedConstruction(drag.constructionId, drag.anchorId);
      editor.emitMap();
    } catch (error) {
      editor.emitNotice(error.message, true);
    }
  }
  editor.emitState();
}

/** Insert a node where the pointer meets a wall. Returns true if it landed. */
export function insertAnchorAtPointer(editor, event) {
  const hit = editor.constructionView.pickConstructionPoint(
    event.clientX,
    event.clientY,
    editor.activeCamera,
  );
  const record = hit && editor.constructionStore.get(hit.constructionId);
  if (!record) return false;
  const closest = closestPointOnCubicBezierPath(record.path, { x: hit.x, z: hit.z });
  if (!closest) return false;
  editor.setSelectedConstruction(hit.constructionId);
  const change = editor.runConstructionCommand({
    type: 'insert_anchor',
    constructionId: hit.constructionId,
    segmentId: closest.segmentId,
    t: closest.t,
  });
  editor.emitState();
  return change !== null;
}

export function deleteSelectedAnchor(editor) {
  const anchorId = editor.selectedAnchorId;
  editor.selectedAnchorId = null;
  const change = editor.runConstructionCommand({
    type: 'delete_anchor',
    constructionId: editor.selectedConstructionId,
    anchorId,
  });
  noticeDroppedDetails(editor, change);
  editor.emitState();
}
