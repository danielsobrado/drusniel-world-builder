/**
 * Solve downhill bed constraints on the complete imported river graph before
 * selecting regional subsets. Exact shared vertices represent confluences.
 */
export function solveCanonicalRiverBeds(rivers, sampleElevation) {
  const nodes = new Map();
  const chains = rivers.map((river) => river.points.map(([x, z]) => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error('Invalid river vertex.');
    const key = `${x}:${z}`;
    let node = nodes.get(key);
    if (!node) {
      const elevation = sampleElevation(x, z);
      if (!Number.isFinite(elevation)) throw new Error('Invalid river elevation.');
      node = { key, elevation: Math.max(0, elevation), downstream: new Set(), bed: undefined };
      nodes.set(key, node);
    }
    return node;
  }));
  for (const chain of chains) {
    for (let i = 1; i < chain.length; i += 1) {
      if (chain[i - 1] !== chain[i]) chain[i - 1].downstream.add(chain[i]);
    }
  }
  const ordered = [...nodes.values()].sort((a, b) => a.elevation - b.elevation
    || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  // The minimum reachable upstream elevation is the largest solution that
  // never raises the original bed. Marking once also handles cycles safely.
  for (const root of ordered) {
    if (root.bed !== undefined) continue;
    root.bed = root.elevation;
    const queue = [root];
    for (let i = 0; i < queue.length; i += 1) {
      for (const next of queue[i].downstream) {
        if (next.bed !== undefined) continue;
        next.bed = root.bed;
        queue.push(next);
      }
    }
  }
  return rivers.map((river, i) => ({
    ...river, bedElevations: chains[i].map((node) => node.bed),
  }));
}
