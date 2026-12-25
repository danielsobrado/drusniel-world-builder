/**
 * Exact generated heights of single terrain vertices, for what stands far beyond the streamed chunks.
 * `request.heightVertices` holds x, z pairs. A town plan that is not at hand throws, as it does for a chunk
 * page; the next call with the same request carries on at the vertex that asked for it.
 */
export function sampleHeightVertices(request, generator) {
  const { heightVertices } = request;
  const progress = request.heightProgress ??= {
    heights: new Float64Array(heightVertices.length / 2), next: 0, generateMs: 0 };
  const started = performance.now();
  try {
    for (; progress.next < progress.heights.length; progress.next += 1) {
      const i = progress.next * 2;
      progress.heights[progress.next] = generator.sampleHeight(heightVertices[i], heightVertices[i + 1]);
    }
  } finally {
    progress.generateMs += performance.now() - started;
  }
  return { heights: progress.heights, generateMs: progress.generateMs };
}

/** The four corners `sampleHeight` reads for each canonical x, z pair, once each, as vertex x, z pairs. */
export function verticesUnder(points, tileSize, wanted = () => true) {
  const seen = new Set(), vertices = [];
  for (let i = 0; i < points.length; i += 2) {
    const x0 = Math.floor(points[i] / tileSize), z0 = Math.floor(-points[i + 1] / tileSize);
    for (let corner = 0; corner < 4; corner += 1) {
      const x = x0 + (corner & 1), z = z0 + (corner >> 1);
      const key = `${x}:${z}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (wanted(x, z)) vertices.push(x, z);
    }
  }
  return Int32Array.from(vertices);
}
