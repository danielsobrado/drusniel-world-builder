import { mkdir, mkdtemp, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { removeDirectoryWithRetry } from './processLifecycle.mjs';

/** Keep the published set readable while its replacement is baked and validated. */
export async function publishTreeAtlases(destination, prepare) {
  const parent = dirname(destination);
  await mkdir(parent, { recursive: true });
  const staging = await mkdtemp(join(parent, '.tree-bake-'));
  const candidate = join(staging, 'assets', 'impostors', 'trees');
  const backup = join(staging, 'previous');
  let keepBackup = false;
  try {
    await mkdir(candidate, { recursive: true });
    await prepare(candidate, staging);
    try {
      await rename(destination, backup);
      keepBackup = true;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    try {
      await rename(candidate, destination);
    } catch (error) {
      if (keepBackup) {
        try {
          await rename(backup, destination);
          keepBackup = false;
        } catch (restoreError) {
          throw new AggregateError([error, restoreError], `Tree atlas publication failed. Previous atlases are at ${backup}.`);
        }
      }
      throw error;
    }
    keepBackup = false;
  } finally {
    if (!keepBackup) await removeDirectoryWithRetry(staging);
  }
}
