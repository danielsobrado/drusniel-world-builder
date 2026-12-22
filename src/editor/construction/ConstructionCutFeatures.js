import { WINDOW_LINK_ARC, resolveWindowGroup } from './ConstructionCutStroke.js';

/** Allocate an opening id that cannot collide with holes left by deletions. */
function nextOpeningFeatureId(record) {
  const used = new Set(record.features.map(({ id }) => id));
  let index = record.features.length + 1;
  while (used.has(`opening-${record.id}-${index}`)) index += 1;
  return `opening-${record.id}-${index}`;
}

/** Put every window within linking reach of `cut` into `group`. */
function linkNearbyWindows(features, cut, group, arcTable) {
  const cutArc = arcTable.toArc(cut.segmentId, cut.arcFraction);
  return features.map((feature) => {
    if (feature.kind !== 'window' || feature.segmentId !== cut.segmentId) return feature;
    const featureArc = arcTable.toArc(feature.segmentId, feature.arcFraction);
    return Math.abs(featureArc - cutArc) > WINDOW_LINK_ARC ? feature : { ...feature, group };
  });
}

/**
 * The record a wall becomes once `cuts` land on it, with the segments they
 * dirty.
 *
 * Shared by the live cut preview and the commit, so the opening the user drags
 * is built by the code that builds the opening they get — the ids, the sill and
 * the window grouping included. Pure: `record` is read, never written, and the
 * store is not involved.
 *
 * @param cuts entries from `resolveCutStroke` that belong to this wall.
 * @param options.styleFor `(cut) => feature fields`; geometry still decides the
 *   kind, the openings grid only expresses a preference.
 * @param options.arcTable the wall's arc table, for window link grouping.
 * @param options.link whether nearby windows share a surround.
 */
export function applyCutFeatures(record, cuts, {
  styleFor,
  arcTable = null,
  link = true,
} = {}) {
  let features = record.features;
  const dirtySegmentIds = new Set();
  for (const cut of cuts) {
    const { segmentId, arcFraction, width } = cut;
    const style = styleFor(cut);
    // Link against the features gathered so far, so a second window in one
    // stroke can join the group the first one just created.
    const working = { ...record, features };
    const group = style.kind === 'window'
      ? resolveWindowGroup(working, { segmentId, arcFraction }, arcTable, { link })
      : null;
    if (group && arcTable) features = linkNearbyWindows(features, cut, group, arcTable);
    features = [
      ...features,
      { id: nextOpeningFeatureId(working), ...style, segmentId, arcFraction, width, group },
    ];
    dirtySegmentIds.add(segmentId);
  }
  return {
    record: { ...record, features, path: { ...record.path, features } },
    dirtySegmentIds: [...dirtySegmentIds],
  };
}
