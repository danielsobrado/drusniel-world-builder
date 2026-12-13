const MAX_FRAME_SECONDS = 0.1;

export function advanceOceanMorph(progress, wanted, elapsedSeconds, duration) {
  const step = Math.min(MAX_FRAME_SECONDS, Math.max(0, elapsedSeconds)) / duration;
  return Math.max(0, Math.min(1, progress + (wanted ? step : -step)));
}

export function oceanMorphWeight(progress) {
  return progress * progress * (3 - 2 * progress);
}

/** At zero, collapse the centre onto the lower-left end of the coarse
 * PlaneGeometry diagonal. Edge midpoints collapse consistently in both cells.
 */
export function morphOceanVertex(u, v, segments, weight) {
  const move = value => {
    const fineIndex = Math.round(value * segments * 2);
    const coarse = Math.floor(fineIndex / 2) / segments;
    return coarse + (value - coarse) * weight;
  };
  return [move(u), move(v)];
}
