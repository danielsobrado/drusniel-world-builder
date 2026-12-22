import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat, utimes } from 'node:fs/promises';
import path from 'node:path';
import { acquirePerfRunLock } from '../perf-run-lock.mjs';

/** Databases a warm profile keeps; everything else a run stored (worlds, settings) is wiped before the next. */
export const KEPT_DATABASES = Object.freeze(['drusniel-derived-cache', 'drusniel-mountain-morphology']);
/** Each kept profile holds the browser's shader cache and up to 256 MB of derived data. */
const MAX_PROFILES = 6;
const GUARD_KEY = 'qaProfileGuard';

/** One profile per browser, window mode and page address, so the arms of an A/B never share data. */
export function qaProfileName({ url, channel = 'chromium', headless = false }) {
  const { origin, pathname, search } = new URL(url);
  const id = createHash('sha256').update(JSON.stringify([channel, headless, origin, pathname, search])).digest('hex').slice(0, 16);
  return `${channel}-${headless ? 'headless' : 'headed'}-${id}`;
}

/** In the page: drop what an earlier run left, except derived data made by these same generators. */
export async function resetQaOrigin({ guard, keep, guardKey }) {
  const same = guard !== null && localStorage.getItem(guardKey) === guard;
  localStorage.clear();
  sessionStorage.clear();
  const kept = [];
  for (const { name } of await indexedDB.databases()) {
    if (same && keep.includes(name)) { kept.push(name); continue; }
    await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = resolve;
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error(`Database ${name} is still open.`));
    });
  }
  if (guard !== null) localStorage.setItem(guardKey, guard);
  return kept;
}

/** The server's generator hash; null where it cannot vouch for one (a dev server), which keeps no data. */
async function readGuard(url) {
  const response = await fetch(new URL('/__worldVisualSource', url)).catch(() => null);
  if (!response?.ok || !response.headers.get('content-type')?.includes('application/json')) return null;
  const manifest = await response.json();
  return manifest.frozen ? manifest.generatorSha256 ?? manifest.sha256 ?? null : null;
}

async function pruneProfiles(root, current) {
  const profiles = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === current) continue;
    profiles.push({ name: entry.name, usedAt: (await stat(path.join(root, entry.name))).mtimeMs });
  }
  profiles.sort((a, b) => b.usedAt - a.usedAt);
  for (const { name } of profiles.slice(MAX_PROFILES - 1)) {
    let release;
    // A profile in use by another run is left alone.
    try { release = acquirePerfRunLock(path.join(root, `${name}.lock`), { label: 'QA profile' }); } catch { continue; }
    try { await rm(path.join(root, name), { recursive: true, force: true }); } catch { /* a file still held: next run */ } finally { release(); }
  }
}

/**
 * A QA browser that starts where the last run of the same address left off: its compiled shaders and,
 * while the generators are unchanged, its derived data. `warm: false`, or a profile another run holds,
 * opens an empty one instead; so does QA_COLD_PROFILE=1 for any runner. `profile.state` says which, and belongs in the report.
 */
export async function openQaBrowser(chromium, { url, root, warm = true, launch = {}, page: pageOptions = {} }) {
  const cold = async state => {
    const browser = await chromium.launch(launch);
    return { profile: { state, kept: [] }, newPage: () => browser.newPage(pageOptions), close: () => browser.close() };
  };
  if (!warm || process.env.QA_COLD_PROFILE === '1') return cold('cold');
  const profiles = path.join(root, 'tmp', 'qa-profiles');
  const name = qaProfileName({ url, channel: launch.channel, headless: launch.headless });
  const directory = path.join(profiles, name);
  await mkdir(profiles, { recursive: true });
  let release;
  try { release = acquirePerfRunLock(path.join(profiles, `${name}.lock`), { label: 'QA profile' }); }
  catch (error) {
    if (error.code !== 'PERF_RUN_BUSY') throw error;
    return cold('cold (profile in use)');
  }
  let context;
  try {
    await pruneProfiles(profiles, name);
    const existed = existsSync(directory);
    const guard = await readGuard(url);
    context = await chromium.launchPersistentContext(directory, { ...launch, ...pageOptions });
    await utimes(directory, new Date(), new Date());
    const profile = { state: existed ? 'warm' : 'new', name, generators: guard, kept: [] };
    let blank = context.pages()[0] ?? null;
    let first = true;
    return {
      profile,
      async newPage() {
        const page = blank ?? await context.newPage();
        blank = null;
        // An empty page of the same origin: storage is reset before the app can open it. Answered here,
        // because a dev server answers any unknown path with the app.
        const blankUrl = new URL('/__qaBlank', url).href;
        await page.route(blankUrl, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
        await page.goto(blankUrl);
        const kept = await page.evaluate(resetQaOrigin, { guard, keep: KEPT_DATABASES, guardKey: GUARD_KEY });
        if (first) profile.kept = kept;
        first = false;
        await page.unroute(blankUrl);
        return page;
      },
      async close() { try { await context.close(); } finally { release(); } },
    };
  } catch (error) {
    await context?.close().catch(() => {});
    release();
    throw error;
  }
}
