import { exportJson, importJson, loadFromBrowser, loadJsonFromUrl } from '../../storage.js';
import { normalizeSceneSettings } from '../../settings/SceneSettings.js';
import { assetFileName, formatBytes } from '../loadingSources.js';
import { escapeHtml } from '../markup.js';
import { contentLibraryUrl, manifestEntries } from './contentLibrary.js';
import { elementByRole, onFilePicked } from './panelElements.js';

const URL_PRESET = 'url:';
const BROWSER_PRESET = 'browser:';

function option(value, label) {
  return `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`;
}

/** A trimmed field value, or an error naming what is missing. */
function requiredValue(input, message) {
  const value = input.value.trim();
  if (!value) throw new Error(message);
  return value;
}

/**
 * World-look presets, map sources and custom GLBs.
 *
 * Its actions do nothing until `attach` supplies the settings runtime.
 *
 * @param {object} deps
 * @param {import('./SceneLoading.js').SceneLoading} deps.sceneLoading
 * @param {(message: string, isError?: boolean) => void} deps.notify
 * @param {(action: string) => boolean} deps.confirmReload asks before unsaved edits are lost
 * @param {() => number} deps.getSelectedTileId the biome a new GLB is placed in
 */
export class SceneSettingsPanel {
  constructor({ root, sceneLoading, notify, confirmReload, getSelectedTileId }) {
    this.sceneLoading = sceneLoading;
    this.notify = notify;
    this.confirmReload = confirmReload;
    this.getSelectedTileId = getSelectedTileId;
    this.runtime = null;
    this.mapLibrary = [];

    this.preset = elementByRole(root, 'scene-settings-preset');
    this.nameInput = elementByRole(root, 'scene-settings-name');
    this.urlInput = elementByRole(root, 'scene-settings-url');
    this.fileInput = elementByRole(root, 'scene-settings-file-input');
    this.mapPreset = elementByRole(root, 'scene-map-preset');
    this.mapUrlInput = elementByRole(root, 'scene-map-url');
    this.assetLayer = elementByRole(root, 'scene-asset-layer');
    this.assetLabel = elementByRole(root, 'scene-asset-label');
    this.assetUrl = elementByRole(root, 'scene-asset-url');
    this.assetScale = elementByRole(root, 'scene-asset-scale');
    this.assetFileInput = elementByRole(root, 'scene-asset-file-input');

    const withRuntime = (action) => async () => {
      if (this.runtime) await action.call(this);
    };
    this.actions = {
      'load-scene-settings': withRuntime(this.loadSelectedLook),
      'save-scene-settings': withRuntime(this.saveLook),
      'export-scene-settings': withRuntime(this.exportLook),
      'import-scene-settings': () => this.fileInput.click(),
      'load-scene-settings-url': withRuntime(this.loadLookUrl),
      'load-scene-map': withRuntime(this.loadSelectedMap),
      'load-scene-map-url': withRuntime(this.loadMapUrl),
      'add-scene-asset-url': withRuntime(this.addAssetUrl),
      'add-scene-asset-local': () => this.assetFileInput.click(),
    };
  }

  bind() {
    onFilePicked(this.fileInput, (file) => this.importLook(file));
    onFilePicked(this.assetFileInput, (file) => this.addLocalAsset(file));
  }

  async attach(runtime) {
    this.runtime = runtime;
    this.nameInput.value = runtime.document.name;
    await this.refreshLibraries();
  }

  async refreshLibraries() {
    // Each source fails independently: a missing manifest must not hide the
    // browser presets, and blocked IndexedDB must not hide the folder library.
    const settingsManifestUrl = contentLibraryUrl('settings/manifest.json');
    const mapManifestUrl = contentLibraryUrl('maps/manifest.json');
    const [settingsManifest, mapManifest, browserSettings] = await Promise.all([
      loadJsonFromUrl(settingsManifestUrl).catch(() => ({})),
      loadJsonFromUrl(mapManifestUrl).catch(() => ({})),
      this.runtime.listBrowserSettings().catch(() => []),
    ]);
    const folderSettings = manifestEntries(settingsManifest.settings, settingsManifestUrl);
    this.mapLibrary = manifestEntries(mapManifest.maps, mapManifestUrl);
    this.preset.innerHTML = [
      option('', 'Choose settings…'),
      ...folderSettings.map(({ url, name }) => option(`${URL_PRESET}${url}`, `Folder · ${name}`)),
      ...browserSettings.map(({ key, name }) => option(`${BROWSER_PRESET}${key}`, `Browser · ${name}`)),
    ].join('');
    this.mapPreset.innerHTML = [
      option('', 'Choose map…'),
      ...this.mapLibrary.map(({ url, name }) => option(url, name)),
    ].join('');
  }

  async loadSelectedLook() {
    const selected = this.preset.value;
    if (!selected) {
      this.notify('Choose a settings preset first.');
      return;
    }
    if (!this.confirmReload('Loading a world look')) return;
    if (selected.startsWith(URL_PRESET)) {
      this.activateUrl(selected.slice(URL_PRESET.length));
    } else if (selected.startsWith(BROWSER_PRESET)) {
      const document = await loadFromBrowser(selected.slice(BROWSER_PRESET.length));
      if (!document) throw new Error('The selected browser settings no longer exist.');
      this.sceneLoading.showReload('Loading world look', document.name ?? '');
      await this.runtime.activate(document);
    }
  }

  async loadLookUrl() {
    const url = requiredValue(this.urlInput, 'Enter a settings URL first.');
    // Validate before the reload: activateUrl navigates away, so a bad
    // document would otherwise fail during boot with no panel to fix it in.
    normalizeSceneSettings(await loadJsonFromUrl(url));
    if (this.confirmReload('Loading a world look')) this.activateUrl(url);
  }

  activateUrl(url) {
    this.sceneLoading.showReload('Loading world look', assetFileName(url));
    this.runtime.activateUrl(url);
  }

  async importLook(file) {
    if (!this.runtime) return;
    try {
      const document = normalizeSceneSettings(await importJson(file));
      if (!this.confirmReload('Loading a world look')) return;
      this.sceneLoading.showReload('Loading world look', file.name);
      await this.runtime.activate(document);
    } catch (error) {
      this.sceneLoading.failReload(error);
      this.notify(error.message, true);
    }
  }

  async saveLook() {
    const name = requiredValue(this.nameInput, 'Enter a settings name first.');
    const saved = await this.runtime.saveNamed(name);
    const value = `${BROWSER_PRESET}${saved.key}`;
    const label = `Browser · ${name}`;
    const existing = [...this.preset.options].find((entry) => entry.value === value);
    if (existing) existing.textContent = label;
    else this.preset.add(new Option(label, value));
    this.preset.value = value;
    this.notify(`Saved "${name}" with map and visual settings.`);
  }

  exportLook() {
    const name = this.nameInput.value.trim() || 'world-look';
    // A file export is the one place worth inlining a locally imported
    // map, so the JSON stands alone on another machine.
    const document = this.runtime.capture(name, { includeMapDocument: true });
    exportJson(
      document,
      `simcity-dnd-settings-${name.toLowerCase().replace(/[^\w-]+/g, '-')}.json`,
    );
    this.notify(
      document.map && !document.map.url && !document.map.document
        ? 'Scene settings exported. The map is recorded by label only —'
          + ' publish it to a URL to make the preset load it elsewhere.'
        : 'Complete scene settings exported.',
    );
  }

  async loadSelectedMap() {
    const url = this.mapPreset.value;
    if (!url) throw new Error('Choose a map first.');
    const name = this.mapLibrary.find((entry) => entry.url === url)?.name;
    await this.sceneLoading.runMapLoad(name ?? 'map', url, () => this.runtime.loadMapUrl(url, name));
    this.notify(`${name ?? 'Map'} loaded.`);
  }

  async loadMapUrl() {
    const url = requiredValue(this.mapUrlInput, 'Enter a map URL first.');
    await this.sceneLoading.runMapLoad('map URL', url, () => this.runtime.loadMapUrl(url));
    this.notify('Map URL loaded.');
  }

  /** The form's fields for a new GLB, whichever way it arrives. */
  assetOptions(fallbackLabel) {
    return {
      layer: this.assetLayer.value,
      label: this.assetLabel.value.trim() || fallbackLabel,
      scale: Number(this.assetScale.value),
      tileIds: [this.getSelectedTileId()],
    };
  }

  async addAssetUrl() {
    const url = requiredValue(this.assetUrl, 'Enter a GLB URL first.');
    if (!this.confirmReload('Adding a GLB')) return;
    this.sceneLoading.showReload('Adding GLB asset', assetFileName(url));
    await this.runtime.addUrlAsset({ ...this.assetOptions('Custom GLB'), url });
  }

  async addLocalAsset(file) {
    if (!this.runtime) return;
    try {
      if (!this.confirmReload('Adding a GLB')) return;
      // This one ends in a page reload, so the overlay is the last thing on
      // screen. Without it a large GLB looks like the button did nothing.
      await this.sceneLoading.run(
        {
          title: 'Adding GLB asset',
          steps: [
            { id: 'store', label: 'Storing the GLB for this browser' },
            { id: 'reload', label: 'Reloading the scene' },
          ],
          detail: `${file.name} · ${formatBytes(file.size)}`,
        },
        async (session) => {
          session?.start('store');
          await this.runtime.addLocalAsset({
            ...this.assetOptions(file.name.replace(/\.glb$/i, '')),
            file,
          });
          session?.start('reload');
        },
      );
    } catch (error) {
      this.notify(error.message, true);
    }
  }
}
