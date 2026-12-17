export function clusterOverrides(store, cx, cz, metres, margin = 0) {
  const size = store.tileSize;
  const halo = Math.ceil(margin / size) + 1;
  const bounds = [Math.floor(cx * metres / size) - halo, Math.ceil((cx+1) * metres / size) + halo,
    Math.floor(cz * metres / size) - halo, Math.ceil((cz+1) * metres / size) + halo];
  const entries = map => map?.size ? map.entriesInRect?.(...bounds) ?? [] : [];
  return { tiles: entries(store.tileOverrides), heights: entries(store.heightOverrides) };
}

export function watchClusterEdits(store, metres, margin, invalidate, reset) {
  return store?.subscribe?.(change => {
    if (change.kind === 'reset') { reset(); return; }
    const points = change.cells ?? change.vertices;
    if (!points?.length) return;
    const visited = new Set();
    const tile = store.tileSize;
    const halo = margin + tile;
    for (const { x, z } of points) {
      for (let i = Math.floor((x*tile-halo)/metres); i <= Math.floor((x*tile+halo)/metres); i++) {
        for (let j = Math.floor((z*tile-halo)/metres); j <= Math.floor((z*tile+halo)/metres); j++) {
          const key = `${i}:${j}`;
          if (visited.has(key)) continue;
          visited.add(key);
          invalidate(i, j);
        }
      }
    }
  });
}
