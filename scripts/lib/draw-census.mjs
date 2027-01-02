/** The stages of a draw that remain for each geometry when draws are merged: its own native command. */
const KEPT_BY_A_MERGE = ['encode'];

const sum = (values) => values.reduce((total, value) => total + value, 0);
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

/** Per frame: how many draws were sent, their milliseconds, and those of draws sent for the first time. */
export function frameTotals({ frames, kinds }) {
  const [draws, ms, firstMs] = [0, 0, 0].map(() => new Array(frames).fill(0));
  for (const kind of kinds) for (const [frame, count, cost, first] of kind.frames) {
    draws[frame] += count; ms[frame] += cost; firstMs[frame] += first;
  }
  return { draws, ms, firstMs };
}

/** Kinds of draw added up by what `keyOf` names them, as means per frame, the costliest first. */
export function groupDraws({ frames, kinds }, keyOf) {
  const groups = new Map();
  for (const kind of kinds) {
    const key = keyOf(kind), group = groups.get(key) ?? { key, draws: 0, commands: 0, ms: 0, firstMs: 0, stages: {}, kinds: [] };
    groups.set(key, group);
    for (const field of ['draws', 'commands', 'ms', 'firstMs']) group[field] += kind[field] / frames;
    for (const [stage, cost] of Object.entries(kind.stages)) group.stages[stage] = (group.stages[stage] ?? 0) + cost / frames;
    group.kinds.push(kind);
  }
  return [...groups.values()].sort((a, b) => b.ms - a.ms);
}

/** What has to be equal before draws can share one, from the easiest merge to the hardest. */
export const MERGES = Object.freeze({
  sameMaterial: { needs: 'one buffer for their geometry', keyOf: kind => [kind.pass, kind.pipeline, kind.textures, kind.materialId].join('|') },
  sameTextures: { needs: 'also a table of material values', keyOf: kind => [kind.pass, kind.pipeline, kind.textures].join('|') },
  sameProgram: { needs: 'also texture arrays', keyOf: kind => [kind.pass, kind.pipeline].join('|') },
});

/**
 * What one draw in place of many would save, in mean milliseconds per frame. `atMost` removes every draw but one of
 * each group; `likely` keeps the native command each geometry still needs. Blended draws are sorted and never merged.
 */
export function mergeSavings(census, { keyOf }) {
  const opaque = { ...census, kinds: census.kinds.filter(kind => kind.transparent === false) };
  return groupDraws(opaque, keyOf).map(group => {
    // A frame with one draw of a group has nothing to merge, whatever other frames hold.
    const perFrame = new Map();
    for (const kind of group.kinds) for (const [frame, draws, ms] of kind.frames) {
      const seen = perFrame.get(frame) ?? { draws: 0, ms: 0 };
      perFrame.set(frame, { draws: seen.draws + draws, ms: seen.ms + ms });
    }
    const atMost = sum([...perFrame.values()].map(({ draws, ms }) => ms * (1 - 1 / draws))) / census.frames;
    const kept = group.ms ? sum(KEPT_BY_A_MERGE.map(stage => group.stages[stage] ?? 0)) / group.ms : 0;
    return { ...group, removedDraws: group.draws - perFrame.size / census.frames, atMost, likely: atMost * (1 - Math.min(1, kept)) };
  }).filter(group => group.atMost > 0).sort((a, b) => b.atMost - a.atMost);
}

/** In the slowest `share` of frames, what each group costs more than in the middling frame, the worst first. */
export function slowestFrames(census, share, keyOf) {
  const totals = frameTotals(census), cost = totals.ms.map((ms, frame) => ms + totals.firstMs[frame]);
  const order = [...cost.keys()].sort((a, b) => cost[b] - cost[a]);
  const slow = new Set(order.slice(0, Math.max(1, Math.round(census.frames * share))));
  const mean = (values) => sum([...slow].map(frame => values[frame])) / slow.size;
  const groups = groupDraws(census, keyOf).map(({ key, kinds }) => {
    const own = frameTotals({ frames: census.frames, kinds });
    const usual = median(own.ms), ms = mean(own.ms), firstMs = mean(own.firstMs);
    return { key, draws: mean(own.draws), usual, ms, firstMs, excess: ms + firstMs - usual };
  }).sort((a, b) => b.excess - a.excess);
  return { frames: slow.size, ms: mean(totals.ms), firstMs: mean(totals.firstMs), groups };
}

/** What each owner would save if its draws of one material became one; an owner is what one change in the code can merge. */
export function ownerSavings(census, owners) {
  const ownerOf = ({ family }) => Object.keys(owners).find(name => owners[name].some(start => family.startsWith(start))) ?? family;
  return groupDraws(census, ownerOf).map(({ kinds, ...owner }) => {
    const groups = mergeSavings({ frames: census.frames, kinds }, MERGES.sameMaterial), total = (field) => sum(groups.map(group => group[field]));
    return { ...owner, removedDraws: total('removedDraws'), atMost: total('atMost'), likely: total('likely') };
  }).sort((a, b) => b.atMost - a.atMost);
}

const materialKey = (kind) => [kind.pass, kind.material, kind.family].join(' · ');

export function summarizeDrawCensus(census, { minimumSavingMs, slowestShare, owners }) {
  const totals = frameTotals(census);
  const merges = Object.fromEntries(Object.entries(MERGES).map(([name, merge]) => {
    const groups = mergeSavings(census, merge);
    return [name, { needs: merge.needs, groups, atMost: sum(groups.map(group => group.atMost)),
      likely: sum(groups.map(group => group.likely)), worthIt: groups.filter(group => group.atMost >= minimumSavingMs) }];
  }));
  return {
    frames: census.frames, drawsP50: median(totals.draws), msP50: median(totals.ms),
    firstMsMean: sum(totals.firstMs) / census.frames,
    passes: groupDraws(census, kind => kind.pass),
    materials: groupDraws(census, materialKey),
    stages: groupDraws(census, () => 'all')[0]?.stages ?? {},
    slowest: slowestFrames(census, slowestShare, materialKey),
    owners: ownerSavings(census, owners),
    merges,
  };
}
