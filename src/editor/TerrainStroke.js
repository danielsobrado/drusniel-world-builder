/**
 * A terrain brush stroke while the pointer is down: cell or vertex index to
 * `{ before, after }`. Overlapping dabs keep the first `before` and the latest
 * `after`, so the whole drag undoes in one step.
 */

/** Fold one dab's patch into the stroke. */
export function mergePatchIntoStroke(stroke, patch) {
  for (let offset = 0; offset < patch.indices.length; offset += 1) {
    const index = patch.indices[offset];
    const after = patch.after[offset];
    const existing = stroke.get(index);
    if (existing) existing.after = after;
    else stroke.set(index, { before: patch.before[offset], after });
  }
}

/** The stroke as one `{ indices, before, after }` patch for history. */
export function patchFromStroke(stroke) {
  const patch = { indices: [], before: [], after: [] };
  for (const [index, change] of stroke) {
    patch.indices.push(index);
    patch.before.push(change.before);
    patch.after.push(change.after);
  }
  return patch;
}
