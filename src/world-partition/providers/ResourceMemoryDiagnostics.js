/** Count backing allocations once, even when several views share a buffer. */
export function directPageMemory(pages) {
  const uniquePages = new Set(pages.filter(Boolean));
  const buffers = new Set();
  for (const page of uniquePages) {
    for (const value of Object.values(page)) {
      if (ArrayBuffer.isView(value)) buffers.add(value.buffer);
      else if (value instanceof ArrayBuffer) buffers.add(value);
    }
  }
  return { pages: uniquePages.size, buffers: buffers.size,
    bytes: [...buffers].reduce((sum, buffer) => sum + buffer.byteLength, 0) };
}

export function terrainMemoryDiagnostics(view, store, partitionPages = []) {
  const cached = [...(store?.cache?.values() ?? [])];
  const published = (view?.slots ?? []).map(slot => slot.page);
  const rendererBytes = view?.renderer?.info?.memory?.total;
  return {
    terrainPageBackingBuffers: directPageMemory([...cached, ...published, ...partitionPages]),
    cachedPages: cached.length,
    slotPages: published.filter(Boolean).length,
    rendererReportedBytes: Number.isFinite(rendererBytes) && rendererBytes >= 0 ? rendererBytes : null,
    // The renderer total includes non-terrain resources; never add it to cell estimates.
    rendererScope: 'whole-renderer',
  };
}

export function sceneLeaseDiagnostics(cache) {
  if (!cache?.entries) return null;
  let references = 0, loaded = 0, pending = 0;
  for (const entry of cache.entries.values()) {
    references += entry.refs;
    if (entry.scene) loaded++;
    else pending++;
  }
  return { entries: cache.entries.size, references, loaded, pending };
}
