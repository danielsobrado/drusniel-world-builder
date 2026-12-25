// A cluster far beyond the streamed chunks stands on ground that nothing has sampled yet, and one fresh
// height costs up to a millisecond. Its points are found first, their heights come from the terrain worker,
// and the build then runs unchanged on heights that are already in the world store's memo.

/** Steps a frame may take before it is asked for time again, where each is only a lookup. */
const LOOKUPS_PER_STEP = 32;

function* every(steps, count) {
  for (let n = 1; ; n += 1) {
    const step = steps.next();
    if (step.done) return step.value;
    if (n % count === 0) yield;
  }
}

/** Every x, z a build samples: the build itself, run over ground it cannot stand on. */
export function* clusterHeightPoints(steps, options) {
  const points = [];
  const known = options.getCachedChunkPlacements;
  yield* every(steps({ ...options,
    sampleHeight: (x, z) => { points.push(x, z); return NaN; },
    // Trees that are already placed bring their own heights.
    getCachedChunkPlacements: known ? (x, z) => (known(x, z) ? [] : null) : null,
  }), LOOKUPS_PER_STEP);
  return points;
}

/**
 * Runs `steps(options)` in the view's sliced builds, with its heights fetched beforehand. Without a terrain
 * worker, or when it fails, the build samples them itself, one a step.
 * @returns {Promise<{ value: any, cpuMs: number }>} `cpuMs` counts the worker's share too: it is what a cached
 *   result saves. The value is null once `isCurrent` says the cluster is gone.
 */
export async function buildOnPreparedHeights({ builds, key, steps, options, store, isCurrent }) {
  let spent = 0, prepared = null;
  if (store?.prepareHeights) {
    const found = await builds.run(key, clusterHeightPoints(steps, options));
    spent = found.cpuMs;
    if (!isCurrent()) return { value: null, cpuMs: spent };
    prepared = await store.prepareHeights(found.value);
    if (!isCurrent()) return { value: null, cpuMs: spent };
  }
  const built = await builds.run(key, prepared ? every(steps(options), LOOKUPS_PER_STEP) : steps(options));
  return { value: built.value, cpuMs: spent + (prepared?.generateMs ?? 0) + built.cpuMs };
}
