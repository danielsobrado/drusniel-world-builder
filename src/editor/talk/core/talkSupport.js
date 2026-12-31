/** Why talk cannot be had. */
export const OBSTACLE = Object.freeze({ graphics: 'graphics', space: 'space' });

const BYTES_PER_MB = 1e6;

/** Whether the graphics card can run the model at all. Loads nothing. @returns {Promise<?string>} what is in the way */
export async function graphicsObstacle({ features }, gpu = globalThis.navigator?.gpu) {
  try {
    const adapter = await gpu?.requestAdapter();
    return adapter && features.every((feature) => adapter.features.has(feature)) ? null : OBSTACLE.graphics;
  } catch {
    return OBSTACLE.graphics;
  }
}

/** Whether the browser has room for the download. One that does not say is taken to have it. */
export async function spaceObstacle({ downloadMB }, storage = globalThis.navigator?.storage) {
  try {
    const { quota, usage = 0 } = await storage.estimate();
    return quota - usage < downloadMB * BYTES_PER_MB ? OBSTACLE.space : null;
  } catch {
    return null;
  }
}
