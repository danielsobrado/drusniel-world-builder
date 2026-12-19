/**
 * What the startup menu remembers: the player's startup preferences and where
 * the last session left off (world and pose), in localStorage. Pure functions
 * over an injected storage so boot decisions are testable without a browser.
 */
const PREFERENCES_KEY = 'drusniel.startup.v1';
const LAST_SESSION_KEY = 'drusniel.lastSession.v1';

/** Worlds the menu can start. `settings` is the scene-settings document the boot path loads. */
export const STARTUP_WORLDS = Object.freeze({
  ilondar: Object.freeze({ id: 'ilondar', label: 'Ilondar', settings: 'settings/ilondar-authored-natural-world.json' }),
  demo: Object.freeze({ id: 'demo', label: 'Demo World', settings: null }),
});
export const STARTUP_QUALITIES = Object.freeze(['', 'low', 'balanced', 'high', 'ultra']);
const DEFAULT_WORLDS = new Set(['menu', 'continue', ...Object.keys(STARTUP_WORLDS)]);
const DEFAULTS = Object.freeze({ defaultWorld: 'menu', skipMenu: false, quality: '' });

/** The world was renamed Astalor -> Ilondar on 2026-12-19; stored preferences and
 * last sessions from before then still carry the old id. */
const RENAMED_WORLDS = Object.freeze({ astalor: 'ilondar' });
const migrateWorldId = (id) => RENAMED_WORLDS[id] ?? id;

function read(storage, key) {
  try {
    return JSON.parse(storage?.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function write(storage, key, value) {
  try {
    storage?.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn(`Startup: could not store ${key}.`, error);
  }
}

export function readStartupPreferences(storage = globalThis.localStorage) {
  const source = read(storage, PREFERENCES_KEY) ?? {};
  const defaultWorld = migrateWorldId(source.defaultWorld);
  return {
    defaultWorld: DEFAULT_WORLDS.has(defaultWorld) ? defaultWorld : DEFAULTS.defaultWorld,
    skipMenu: source.skipMenu === true,
    quality: STARTUP_QUALITIES.includes(source.quality) ? source.quality : DEFAULTS.quality,
  };
}

export function writeStartupPreferences(preferences, storage = globalThis.localStorage) {
  write(storage, PREFERENCES_KEY, { ...readStartupPreferences(storage), ...preferences });
}

export function readLastSession(storage = globalThis.localStorage) {
  const session = read(storage, LAST_SESSION_KEY);
  const world = migrateWorldId(session?.world);
  if (!session || !STARTUP_WORLDS[world]) return null;
  const pose = session.pose;
  const validPose = pose && ['x', 'z', 'yaw', 'pitch'].every((key) => Number.isFinite(pose[key]))
    && ['player', 'edit'].includes(pose.mode);
  return {
    world,
    pose: validPose ? pose : null,
    savedWorld: session.savedWorld == null ? null : migrateWorldId(session.savedWorld),
  };
}

export function writeLastSession(patch, storage = globalThis.localStorage) {
  write(storage, LAST_SESSION_KEY, { ...(read(storage, LAST_SESSION_KEY) ?? {}), ...patch });
}

/**
 * How this page starts. Any query string (or a webdriver) means a link, QA run or reload handoff
 * is in charge, so the menu stays out of the way (`null`: boot as the URL says).
 * Otherwise the menu, unless the player chose to skip it for a default world;
 * `?menu` always brings it back.
 */
export function resolveStartupLaunch({ search, preferences, lastSession, automated = false }) {
  const params = new URLSearchParams(search ?? '');
  if (params.has('menu')) return 'menu';
  // QA runners open the bare URL too; a menu would wait for a click forever.
  if (automated || [...params.keys()].length > 0) return null;
  if (!preferences.skipMenu || preferences.defaultWorld === 'menu') return 'menu';
  if (preferences.defaultWorld === 'continue') return lastSession ? { kind: 'continue' } : 'menu';
  return { kind: preferences.defaultWorld };
}

/**
 * Which menu world this page shows, read from the URL the boot path uses — so a
 * reload or renderer recovery keeps tracking it. Pages with any other parameter
 * (QA runs, links to a look) are not a player's session and are not tracked.
 */
export function startupWorldForUrl(search) {
  const params = new URLSearchParams(search);
  if ([...params.keys()].some((key) => key !== 'settings')) return null;
  const settings = params.get('settings');
  // A pre-rename link still points at the old settings filename.
  if (settings?.endsWith('settings/astalor-authored-natural-world.json')) return 'ilondar';
  return Object.values(STARTUP_WORLDS).find((world) => (world.settings
    ? settings?.endsWith(world.settings) : !settings))?.id ?? null;
}
