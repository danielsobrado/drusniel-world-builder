import { createHash } from 'node:crypto';
import path from 'node:path';

/** Modules whose results are kept in the browser's derived caches; what they import can change those results. */
export const GENERATOR_ENTRIES = Object.freeze([
  'src/editor/world/worldChunk.worker.js',
  'src/editor/world/WorkerBackedWorldStore.js',
  'src/editor/world/PreparedPlacementStore.js',
  'src/editor/world/settlements/view/SettlementPlanPreparation.js',
  'src/editor/stylized/hlod/CanopyStandHlodView.js',
  'src/editor/stylized/hlod/RockClusterHlodView.js',
  'src/editor/stylized/hlod/RegionalBuilds.js',
  'src/editor/construction/render/ConstructionCompoundHlodView.js',
  'src/editor/import/PrepareAzgaarImport.js',
  'src/cache/createDerivedCache.js',
  'src/labs/lab.worker.js',
]);
/** Data the generators read: every setting, and the models the distant proxies are built from. */
const isGeneratorData = name => name === 'editor.config.yaml' || name.startsWith('config/')
  || name === 'assets/runtime-asset-manifest.json' || name === 'package-lock.json';
const IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*['"](\.[^'"?]+)|new URL\(\s*['"](\.[^'"?]+)['"]\s*,\s*import\.meta\.url/g;

/**
 * One hash of everything that can change a derived cache's contents, so a browser profile kept
 * between runs is reused only while its data would still be generated the same. Cache keys carry
 * hand-bumped schema versions; this catches the change that forgot to bump one.
 * @param {string[]} names repo-relative files of the snapshot
 * @param {(name: string) => Buffer | string | undefined} read
 * @param {readonly string[]} [entries] whose results they are
 * @param {(name: string) => boolean} [isData] which files count although nothing imports them
 */
export function hashGenerators(names, read, entries = GENERATOR_ENTRIES, isData = isGeneratorData) {
  const known = new Set(names), reached = new Set(), queue = entries.filter(name => known.has(name));
  if (queue.length === 0) return null;
  while (queue.length) {
    const name = queue.pop();
    if (reached.has(name)) continue;
    reached.add(name);
    if (!/\.(?:m?js|ts)$/.test(name)) continue;
    for (const [, module, url] of String(read(name)).matchAll(IMPORT)) {
      const target = path.posix.join(path.posix.dirname(name), module ?? url);
      if (known.has(target)) queue.push(target);
    }
  }
  for (const name of names) if (isData(name)) reached.add(name);
  const digest = createHash('sha256');
  for (const name of [...reached].sort()) digest.update(name).update('\0').update(read(name)).update('\0');
  return digest.digest('hex');
}
