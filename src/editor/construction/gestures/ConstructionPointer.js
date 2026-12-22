import { constructionCutIntent } from '../ConstructionPointerIntent.js';
import { beginAnchorDrag, finishAnchorDrag, insertAnchorAtPointer, moveAnchorDrag } from './AnchorGesture.js';
import { beginStroke, extendStroke, finishStroke } from './DrawGesture.js';

/**
 * Routes the wall tool's pointer events to the gesture they belong to.
 *
 * The gestures are functions over the editor controller rather than objects of
 * their own: whether a stroke or an anchor drag is under way is controller
 * state that the escape stack, the gizmo and the natural-editor layer also
 * read, so it has one home there.
 */

function pickHandle(editor, event) {
  return editor.constructionView.pickHandle?.(event.clientX, event.clientY, editor.activeCamera);
}

function pickWall(editor, event) {
  return editor.constructionView.pickConstruction(
    event.clientX,
    event.clientY,
    editor.activeCamera,
  );
}

function selectWallUnderPointer(editor, event) {
  const constructionId = pickWall(editor, event);
  editor.setSelectedConstruction(constructionId);
  // Selecting a wall raises its action cluster; clicking away dismisses it.
  // Opened here rather than from `setSelectedConstruction`, which also runs
  // for programmatic selection where there is no pointer to anchor to.
  if (constructionId) editor.constructionGizmo?.open(constructionId, event);
  else editor.constructionGizmo?.close();
  editor.emitState();
}

function beginEdit(editor, event) {
  const handle = pickHandle(editor, event);
  if (handle) {
    beginAnchorDrag(editor, event, handle);
    return;
  }
  editor.selectedAnchorId = null;
  // Double-clicking a wall inserts a node there. The split is exact, so the
  // wall does not move — adding a control point must never feel like a
  // mistake the user has to undo.
  if (event.detail >= 2 && insertAnchorAtPointer(editor, event)) return;
  selectWallUnderPointer(editor, event);
}

export function beginConstructionGesture(editor, event) {
  if ((event.altKey || editor.constructionCutArmed)
    && constructionCutIntent(event, pickHandle(editor, event), editor.constructionCutArmed)) {
    editor.constructionMode = 'draw';
  }
  if (editor.constructionMode === 'edit') {
    beginEdit(editor, event);
    return;
  }
  const point = editor.pickCanonicalConstructionPoint(event);
  if (point) beginStroke(editor, event, point);
}

export function moveConstructionGesture(editor, event) {
  const point = editor.pickCanonicalConstructionPoint(event);
  if (!point) return;
  if (editor.constructionDrawing && editor.constructionStroke) extendStroke(editor, event, point);
  else if (editor.constructionAnchorDrag) moveAnchorDrag(editor, event, point);
}

export function finishConstructionGesture(editor, event) {
  editor.constructionAudio?.end();
  if (editor.canvas.hasPointerCapture(event.pointerId)) {
    editor.canvas.releasePointerCapture(event.pointerId);
  }
  if (editor.constructionDrawing) finishStroke(editor, event);
  else if (editor.constructionAnchorDrag) finishAnchorDrag(editor);
}

/**
 * Open the radial palette on the wall under the cursor.
 *
 * The composition root supplies the palette; without one the right button is
 * left entirely to the camera, which is the correct fallback rather than a
 * broken menu.
 */
export function openPaletteAtPointer(editor, event) {
  if (!editor.constructionPalette || !editor.constructionView) return;
  const constructionId = pickWall(editor, event);
  if (!constructionId) return;
  editor.setSelectedConstruction(constructionId);
  // One menu on a wall at a time: the cluster and the palette both anchor to
  // the pointer, so leaving both up would overlap them on the same spot.
  editor.constructionGizmo?.close();
  editor.constructionPalette.open(constructionId, event);
  editor.emitState();
}
