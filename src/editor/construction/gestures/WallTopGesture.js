import { closestPointOnCubicBezierPath } from '../curve/CubicBezierPath.js';
import { TOP_RADIUS_RANGE, applyTopEdit, flattenTop } from '../masonry/WallTopEdit.js';

/** Commit a raise/lower burst as one history entry once the keys settle. */
const TOP_EDIT_COMMIT_MS = 250;
/** Metres `[` and `]` add to or take from the falloff radius. */
const TOP_RADIUS_STEP = 0.5;

/** A wall and its arc table, or `null` when either is not there yet. */
function wallWithArcTable(editor, constructionId) {
  const record = editor.constructionStore.get(constructionId);
  const arcTable = editor.constructionView?.arcTableFor(constructionId);
  return record && arcTable ? { record, arcTable } : null;
}

/** Every segment that carries a top profile in either version of the wall top. */
function profiledSegmentIds(before, after) {
  return [...new Set([...before.profile, ...after.profile].map(({ segmentId }) => segmentId))];
}

/**
 * Which point of which wall the pointer is over, in arc length.
 *
 * `closestPointOnCubicBezierPath` returns the Bézier parameter `t`, not an
 * arc fraction; converting through `arcFractionForParameter` is what keeps a
 * raise landing under the cursor on an unevenly parameterised curve.
 */
function arcUnderPointer(editor, event) {
  if (editor.tool !== 'construction' || !editor.constructionView || !editor.constructionStore) {
    return null;
  }
  const hit = editor.constructionView.pickConstructionPoint(
    event.clientX,
    event.clientY,
    editor.activeCamera,
  );
  const wall = hit && wallWithArcTable(editor, hit.constructionId);
  if (!wall) return null;
  const { record, arcTable } = wall;
  const { segmentId, t } = closestPointOnCubicBezierPath(record.path, { x: hit.x, z: hit.z });
  return {
    constructionId: hit.constructionId,
    s: arcTable.toArc(segmentId, arcTable.arcFractionForParameter(segmentId, t)),
  };
}

export function trackHoveredArc(editor, event) {
  editor.hoveredArc = arcUnderPointer(editor, event);
}

function adjustTopRadius(editor, delta) {
  const [low, high] = TOP_RADIUS_RANGE;
  editor.constructionTopRadius = Math.max(
    low,
    Math.min(high, editor.constructionTopRadius + delta),
  );
  editor.emitNotice(`Wall top radius ${editor.constructionTopRadius.toFixed(1)} m`);
  editor.emitState();
}

/**
 * Raise or lower the wall top under the pointer.
 *
 * The edit is applied to the store immediately so it is visible while the key
 * is held, but the history entry is deferred: `pendingTopEdit` keeps the
 * pre-burst record so one undo reverses the whole burst.
 */
function nudgeWallTop(editor, direction) {
  if (!editor.hoveredArc || !editor.constructionStore) return;
  const { constructionId, s } = editor.hoveredArc;
  const wall = wallWithArcTable(editor, constructionId);
  if (!wall) return;
  const { record, arcTable } = wall;
  const top = applyTopEdit(record, arcTable, {
    centre: s,
    direction,
    radius: editor.constructionTopRadius,
  });
  if (!top) return;

  if (editor.pendingTopEdit?.constructionId !== constructionId) {
    editor.flushTopEdit();
    editor.pendingTopEdit = { constructionId, before: record };
  }
  editor.constructionStore.update(constructionId, { ...record, top }, {
    dirtySegmentIds: profiledSegmentIds(record.top, top),
  });
  clearTimeout(editor.pendingTopEditTimer);
  editor.pendingTopEditTimer = setTimeout(() => editor.flushTopEdit(), TOP_EDIT_COMMIT_MS);
  editor.emitState();
}

/** Turn a settled raise/lower burst into one history entry. */
export function commitPendingTopEdit(editor) {
  clearTimeout(editor.pendingTopEditTimer);
  editor.pendingTopEditTimer = null;
  const pending = editor.pendingTopEdit;
  editor.pendingTopEdit = null;
  const after = pending && editor.constructionStore?.get(pending.constructionId);
  if (!after) return;
  editor.commitHistory(Object.freeze({
    kind: 'construction',
    before: pending.before,
    after,
    dirtySegmentIds: Object.freeze(profiledSegmentIds(pending.before.top, after.top)),
    materialOnly: false,
  }));
}

/** Palette action: discard the profile and keep the wall's mean height. */
export function setWallTopStyle(editor, style) {
  const constructionId = editor.selectedConstructionId ?? editor.hoveredArc?.constructionId;
  if (!constructionId || !editor.constructionStore) return;
  const wall = wallWithArcTable(editor, constructionId);
  if (!wall) return;
  editor.flushTopEdit();
  const top = style === 'flat'
    ? flattenTop(wall.record, wall.arcTable)
    : { ...wall.record.top, style };
  editor.runConstructionCommand({ type: 'set_top_profile', constructionId, top });
}

/**
 * Build-tool key handling. Returns true when the press was consumed.
 *
 * Arrow keys raise and lower the wall top under the pointer; `[` and `]`
 * size the falloff. Both are only claimed while the Build tool is active and
 * a wall is actually hovered, so nothing is stolen from the other tools.
 */
export function handleWallTopKey(editor, event) {
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  switch (event.key) {
    case 'ArrowUp':
    case 'ArrowDown':
      if (!editor.hoveredArc) return false;
      event.preventDefault();
      nudgeWallTop(editor, event.key === 'ArrowUp' ? 1 : -1);
      return true;
    case '[':
    case ']':
      event.preventDefault();
      adjustTopRadius(editor, event.key === '[' ? -TOP_RADIUS_STEP : TOP_RADIUS_STEP);
      return true;
    default:
      return false;
  }
}
