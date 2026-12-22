import { executeConstructionCommand } from '../ConstructionCommands.js';
import { constructionPathFromGesture } from '../ConstructionDrawingPath.js';
import { snappingEnabled } from '../curve/CurveSnapping.js';
import { assertSimplePath, isSimplePath } from './pathValidity.js';
import { commitCutStroke, previewCutStroke } from './CutGesture.js';

/** Pointer travel, in metres, before a stroke takes another sample. */
const MIN_SAMPLE_DISTANCE = 0.12;
/** Shapes defined by where the drag began and where it is now. */
const TWO_POINT_SHAPES = Object.freeze(['line', 'circle']);
const PREVIEW_ID = 'construction-preview';

/** Start a stroke at `point`: a new wall, or a cut when Alt is held or armed. */
export function beginStroke(editor, event, point) {
  editor.setSelectedConstruction(null);
  editor.constructionStroke = [point];
  editor.constructionDrawing = true;
  // Alt turns the freehand gesture into a cut: the stroke carves openings in
  // the walls it crosses instead of becoming a wall itself. The gizmo's cut
  // button arms the same thing for a pointer that cannot hold a modifier.
  editor.constructionCutStroke = event.altKey || editor.constructionCutArmed;
  editor.constructionAudio?.begin(editor.constructionCutStroke ? 'cut' : 'draw', point);
  editor.canvas.setPointerCapture(event.pointerId);
  editor.emitState();
}

/** Add `point` to the stroke if the pointer has moved far enough. */
function sampleStroke(editor, point) {
  const stroke = editor.constructionStroke;
  const previous = stroke.at(-1);
  if (Math.hypot(point.x - previous.x, point.z - previous.z) < MIN_SAMPLE_DISTANCE) return false;
  if (!editor.constructionCutStroke && TWO_POINT_SHAPES.includes(editor.constructionShape)) {
    editor.constructionStroke = [stroke[0], point];
  } else {
    stroke.push(point);
  }
  editor.constructionAudio?.move(point);
  return true;
}

function previewWall(editor) {
  const stroke = editor.constructionStroke;
  if (stroke.length < 2) return;
  try {
    const path = constructionPathFromGesture(stroke, {
      shape: editor.constructionShape,
      id: PREVIEW_ID,
    });
    if (!path) {
      editor.constructionView.clearDraft();
      return;
    }
    editor.constructionView.setDraft(editor.constructionDraftRecord(path, PREVIEW_ID), {
      valid: isSimplePath(path),
    });
  } catch {
    editor.constructionView.clearDraft();
  }
}

export function extendStroke(editor, event, point) {
  const sampled = sampleStroke(editor, point);
  if (!editor.constructionCutStroke) {
    previewWall(editor);
    return;
  }
  // A cut is not a wall, so it gets no wall preview. It gets the wall's
  // own shell instead, carved by the opening it would leave: the arch and
  // its width are visible before release, and the drag never touches
  // masonry. Resolving only on a new sample keeps the path off the
  // candidate query in between.
  if (sampled) {
    previewCutStroke(editor, editor.constructionStroke, { link: snappingEnabled(event) });
  }
}

function commitWall(editor, stroke) {
  try {
    const id = editor.constructionStore.nextConstructionId();
    const path = constructionPathFromGesture(stroke, { shape: editor.constructionShape, id });
    if (!path) {
      editor.emitNotice('Drag at least 0.5 metres to create a wall.', true);
      return;
    }
    assertSimplePath(path);
    editor.commitHistory(executeConstructionCommand(editor.constructionStore, {
      type: 'create',
      record: editor.constructionDraftRecord(path, id),
    }));
    // The tool stays in draw mode. The plan's first minute is "release to
    // keep it, then draw the next one", and selecting the new wall is not an
    // edit gesture, so neither may switch the pointer away from drawing.
    editor.setSelectedConstruction(id);
    editor.emitMap();
  } catch (error) {
    editor.emitNotice(error.message, true);
  }
}

export function finishStroke(editor, event) {
  const stroke = editor.constructionStroke ?? [];
  const cutting = editor.constructionCutStroke;
  editor.constructionDrawing = false;
  editor.constructionStroke = null;
  editor.constructionCutStroke = false;
  // Arming is one-shot. A cut mode that stayed on would turn the next
  // ordinary drag into a carve, which looks like the wall tool breaking.
  editor.constructionCutArmed = false;
  editor.constructionView.clearDraft();
  if (cutting) {
    // Left Ctrl suppresses auto-linking nearby windows into a shared group,
    // exactly as it suppresses snapping — the same one predicate.
    commitCutStroke(editor, stroke, { link: snappingEnabled(event) });
  } else {
    commitWall(editor, stroke);
  }
  editor.emitState();
}
