import { cutFeatureStyle, resolveCutStroke } from '../ConstructionCutStroke.js';
import { applyCutFeatures } from '../ConstructionCutFeatures.js';
import { constructionsNear } from '../ConstructionProximity.js';
import { createWallTopProfile } from '../masonry/WallTopProfile.js';

function arcTableFor(editor, constructionId) {
  return editor.constructionView?.arcTableFor(constructionId) ?? null;
}

/** The wall top above arc position `s`, which sizes an opening it contains. */
function openingCrownAt(editor, record, s) {
  const arcTable = arcTableFor(editor, record.id);
  return arcTable
    ? createWallTopProfile(record, arcTable).heightAt(s)
    : record.dimensions.height;
}

function resolveCuts(editor, stroke, records) {
  return resolveCutStroke(stroke, records, {
    arcTableFor: (id) => arcTableFor(editor, id),
    heightAt: (record, s) => openingCrownAt(editor, record, s),
  });
}

/** `record` with `cuts` carved in the style the openings grid has chosen. */
function carve(editor, record, cuts, link) {
  return applyCutFeatures(record, cuts, {
    arcTable: arcTableFor(editor, record.id),
    link,
    styleFor: (cut) => cutFeatureStyle(cut, editor.constructionOpening),
  });
}

function groupByWall(cuts) {
  const byWall = new Map();
  for (const cut of cuts) {
    if (!byWall.has(cut.constructionId)) byWall.set(cut.constructionId, []);
    byWall.get(cut.constructionId).push(cut);
  }
  return byWall;
}

/** One Alt-drag is one undo step, however many walls it carved. */
function commitWallChanges(editor, changes) {
  if (changes.length === 1) {
    editor.commitHistory(changes[0]);
  } else if (changes.length > 1) {
    editor.commitHistory(Object.freeze({
      kind: 'construction-batch',
      changes: Object.freeze(changes),
    }));
  }
}

/**
 * Turn a finished Alt-drag into openings on the walls it touched.
 *
 * Each crossing becomes an arch; a stroke that stops against a wall becomes a
 * door. Repeated strokes stack arches until the field masonry between them is
 * consumed, which is how a standalone arcade gets built.
 */
export function commitCutStroke(editor, stroke, { link = true } = {}) {
  const store = editor.constructionStore;
  if (!store || stroke.length < 2) return;
  const cuts = resolveCuts(editor, stroke, store.list());
  if (cuts.length === 0) {
    editor.emitNotice('Draw across a wall to carve an arch, or up to one for a door.', true);
    return;
  }

  const changes = [];
  let added = 0;
  for (const [constructionId, wallCuts] of groupByWall(cuts)) {
    const before = store.get(constructionId);
    if (!before) continue;
    const { record, dirtySegmentIds } = carve(editor, before, wallCuts, link);
    const after = store.update(constructionId, record, { dirtySegmentIds });
    added += wallCuts.length;
    changes.push(Object.freeze({
      kind: 'construction',
      before,
      after,
      dirtySegmentIds: Object.freeze([...dirtySegmentIds]),
      materialOnly: false,
      dropped: 0,
    }));
  }
  commitWallChanges(editor, changes);
  if (added > 0) {
    editor.emitNotice(`Carved ${added} opening${added === 1 ? '' : 's'}.`);
    editor.emitMap();
  }
}

/** The one wall a cut stroke is about to carve, as a draft record. */
function resolveCutPreview(editor, stroke, link) {
  if (!editor.constructionStore || stroke.length < 2) return null;
  const near = constructionsNear(editor.constructionStore.list(), stroke);
  if (near.length === 0) return null;
  const cuts = resolveCuts(editor, stroke, near.map(({ record }) => record));
  // Nearest first: that is the wall the pointer is on. The view drafts one
  // wall at a time, and the stroke has not been resolved far enough to say
  // which of several crossed walls the user is looking at.
  const target = near.find(({ record }) => cuts.some((cut) => cut.constructionId === record.id));
  if (!target) return null;
  const constructionId = target.record.id;
  const wallCuts = cuts.filter((cut) => cut.constructionId === constructionId);
  return { constructionId, record: carve(editor, target.record, wallCuts, link).record };
}

/**
 * Show what the cut stroke would carve, without carving it.
 *
 * The draft is the wall's own record carrying the tentative openings, so the
 * preview shell carves the real contour — the same `OpeningLayout` arch, sill
 * and width the commit will produce. Nothing is written to the store while the
 * pointer is down: the openings land on release, which is what keeps the drag
 * off the masonry build.
 */
export function previewCutStroke(editor, stroke, { link = true } = {}) {
  const preview = resolveCutPreview(editor, stroke, link);
  if (!preview) {
    editor.constructionView.clearDraft();
    return;
  }
  editor.constructionView.setDraft(preview.record, {
    constructionId: preview.constructionId,
    valid: true,
  });
}
