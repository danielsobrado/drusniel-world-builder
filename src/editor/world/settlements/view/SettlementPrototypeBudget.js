/** Count unique backing stores, including shared views. */
export function packedMeshBytes(data) {
  const buffers = new Set();
  for (const part of [...(data.near ?? []), ...(data.far ?? [])]) {
    if (part.index?.buffer) buffers.add(part.index.buffer);
    for (const attribute of Object.values(part.attributes)) if (attribute.array?.buffer) buffers.add(attribute.array.buffer);
  }
  return [...buffers].reduce((sum, buffer) => sum + buffer.byteLength, 0);
}

export function canDispatchPrototype(inFlight, built, settings) {
  return inFlight + built.length < settings.maxOutstandingBuilds
    && built.reduce((sum, item) => sum + item.bytes, 0) < settings.maxPendingMeshMiB * 1024 ** 2;
}

export function takeNearestBuilt(built) {
  if (!built.length) return null;
  let best = 0;
  for (let i = 1; i < built.length; i += 1) {
    if (built[i].entry.priority < built[best].entry.priority) best = i;
  }
  return built.splice(best, 1)[0];
}

/** Retain exact referenced keys; unfinished sites conservatively retain their dressing. */
export function settlementResidencyFilter(sites) {
  const exact = new Set();
  const prefixes = [];
  for (const site of sites) {
    if (site.placements && site.keyCounts) {
      for (const key of site.keyCounts.keys()) exact.add(key);
    } else if (site.poolPrefix) prefixes.push(site.poolPrefix);
  }
  return key => exact.has(key) || prefixes.some(prefix => key.startsWith(prefix));
}
