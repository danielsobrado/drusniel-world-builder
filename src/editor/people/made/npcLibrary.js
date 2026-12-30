/**
 * The NPC library with the workers of the game. Import this file only on demand: neither the library nor its workers
 * belong to startup.
 */
import { createBuilder as createLabBuilder } from '../../../labs/npcs.js';

export * from '../../../labs/npcs.js';

/** Bodies are built on threads of their own. */
export const createBuilder = (options) => createLabBuilder({
  ...options,
  createWorker: () => new Worker(new URL('./npcBody.worker.js', import.meta.url), { type: 'module' }),
});
