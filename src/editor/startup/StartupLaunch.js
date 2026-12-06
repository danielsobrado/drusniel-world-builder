import { postProcessingSettingsToPlain } from '../../render/postprocessing/PostProcessingSettings.js';
import { applyPostProcessingPreset } from '../../render/postprocessing/PostProcessingPresets.js';
import { showStartupMenu } from './StartupMenu.js';
import {
  STARTUP_WORLDS, readLastSession, readStartupPreferences, resolveStartupLaunch, writeLastSession,
} from './StartupPreferences.js';

export { startupWorldForUrl } from './StartupPreferences.js';

const LAST_SESSION_INTERVAL_MS = 5000;

function contentLibraryUrl(relativePath, base = import.meta.env?.BASE_URL ?? '/') {
  return `${base.endsWith('/') ? base : `${base}/`}${relativePath}`;
}

/**
 * Before any 3D work: show the menu (or apply the skip preference) and point the
 * existing `?settings=` boot path at the chosen world. Returns what still has to
 * happen once the editor runs (import a file, restore a save and pose, apply
 * quality), or null when the URL is in charge.
 */
export async function chooseStartupLaunch({ location = globalThis.location, history = globalThis.history,
  storage = globalThis.localStorage } = {}) {
  const preferences = readStartupPreferences(storage);
  const lastSession = readLastSession(storage);
  const decision = resolveStartupLaunch({ search: location.search, preferences, lastSession,
    automated: globalThis.navigator?.webdriver === true });
  if (decision === null) return null;
  const choice = decision === 'menu' ? await showStartupMenu({ lastSession, storage }) : decision;
  const world = choice.kind === 'continue' ? lastSession.world : STARTUP_WORLDS[choice.kind]?.id ?? null;
  const settings = STARTUP_WORLDS[world]?.settings;
  // Same URL the settings library would produce, so reloading reopens this world.
  history.replaceState(history.state, '', settings
    ? `${location.pathname}?settings=${encodeURIComponent(contentLibraryUrl(settings))}`
    : location.pathname);
  return {
    kind: choice.kind,
    file: choice.file ?? null,
    pose: choice.kind === 'continue' ? lastSession.pose : null,
    restoreSave: choice.kind === 'continue' && lastSession.savedWorld === world,
    quality: preferences.quality,
  };
}

/** After boot: the parts of the choice the boot path cannot do itself. */
export async function runStartupLaunch(launch, { ui, postProcessingStore, cameraCutCoordinator, editorCamera, floatingOrigin }) {
  if (!launch) return;
  if (launch.quality) {
    postProcessingStore.set(postProcessingSettingsToPlain(applyPostProcessingPreset(launch.quality, postProcessingStore.get())),
      { markCustom: false });
  }
  if (launch.kind === 'import' && launch.file) await ui.importMapFile(launch.file);
  if (launch.restoreSave) await ui.handleAction('load');
  const pose = launch.pose;
  if (!pose) return;
  if (pose.mode === 'player') {
    // Through the camera cut, so the entry gate holds the player until the spot is ready.
    await cameraCutCoordinator.cut({ x: pose.x, z: pose.z, yaw: pose.yaw, pitch: pose.pitch, mode: 'player' });
  } else {
    const render = floatingOrigin.toRender(pose.x, pose.z);
    editorCamera.focusWorld(render.x, render.z);
  }
}

/** Remembers where the player is, so Continue can put them back. Returns a disposer. */
export function trackLastSession({ world, viewModeController, playerController, floatingOrigin, walkMode, ui,
  storage = globalThis.localStorage }) {
  if (!world) return () => {};
  const record = () => {
    const walking = viewModeController.mode === walkMode;
    const focus = viewModeController.getFocusWorld();
    const canonical = floatingOrigin.toCanonical(focus.x, focus.z);
    writeLastSession({ world, pose: { x: canonical.x, z: canonical.z, yaw: walking ? playerController.yaw : 0,
      pitch: walking ? playerController.pitch : 0, mode: walking ? 'player' : 'edit' } }, storage);
  };
  writeLastSession({ world, ...(readLastSession(storage)?.world === world ? {} : { savedWorld: null, pose: null }) }, storage);
  ui.onSaved = () => writeLastSession({ savedWorld: world }, storage);
  const timer = setInterval(record, LAST_SESSION_INTERVAL_MS);
  globalThis.addEventListener?.('pagehide', record);
  return () => {
    clearInterval(timer);
    globalThis.removeEventListener?.('pagehide', record);
    if (ui.onSaved) ui.onSaved = null;
  };
}
