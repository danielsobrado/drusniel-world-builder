import './NaturalPlayerSettings.css';
import combatConfig from '../../../config/combat.yaml?compiled';
import { DIFFICULTY_EVENT, readDifficulty, writeDifficulty } from '../combat/DifficultyPreference.js';
import { readHudMetricsPreference,writeHudMetricsPreference } from '../player/hud/HudMetricsPreference.js';
import {
  HUD_PREFERENCES_EVENT,
  applyHudScaleVariable,
  readHudPreferences,
  writeHudPreferences,
} from '../player/hud/HudPreferences.js';
import {
  getAudioState,
  setAudioEnabled,
  setMasterVolume,
  setMusicVolume,
} from '../audio/index.js';
import { TalkSettings } from '../talk/TalkSettings.js';
import { NATURAL_EDITOR_UI_CONFIG } from './NaturalEditorUiConfig.generated.js';

function readStoredBoolean(key) {
  try {
    const value = globalThis.localStorage?.getItem(key);
    if (value === 'true') return true;
    if (value === 'false') return false;
  } catch {
    // Browser storage is optional.
  }
  return null;
}

function writeStoredBoolean(key, value) {
  try {
    globalThis.localStorage?.setItem(key, String(Boolean(value)));
  } catch {
    // Browser storage is optional.
  }
}

function prefersReducedMotion() {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

function applyReducedMotion(enabled) {
  document.documentElement.classList.toggle(
    NATURAL_EDITOR_UI_CONFIG.playerSettings.reducedMotionClass,
    enabled,
  );
}

const { difficulty: DIFFICULTY } = combatConfig;

function settingsMarkup({ audioEnabled, masterVolume, musicVolume, reducedMotion, metrics, hudPrefs, difficulty }) {
  const volumePercent = Math.round(masterVolume * 100);
  const musicPercent = Math.round(musicVolume * 100);
  return `
    <section class="natural-player-settings" aria-label="Player settings">
      <div class="natural-player-settings__head">
        <div>
          <strong>Gameplay</strong>
          <span>How hard beasts and bandits are to face.</span>
        </div>
      </div>
      <label class="natural-player-setting natural-player-setting--select">
        <span>
          <strong>Difficulty</strong>
          <small data-natural-difficulty-about>${DIFFICULTY.levels[difficulty].about}</small>
        </span>
        <select data-natural-setting="difficulty">
          ${Object.entries(DIFFICULTY.levels).map(([id, { label }]) => `<option value="${id}" ${id === difficulty ? 'selected' : ''}>${label}</option>`).join('')}
        </select>
      </label>
      <div class="natural-player-settings__head natural-player-settings__subhead">
        <div>
          <strong>Comfort</strong>
          <span>Sound, motion and interaction essentials.</span>
        </div>
      </div>
      <label class="natural-player-setting natural-player-setting--toggle">
        <span>
          <strong>Sound</strong>
          <small>World and interface audio</small>
        </span>
        <input type="checkbox" data-natural-setting="sound" ${audioEnabled ? 'checked' : ''} />
      </label>
      <label class="natural-player-setting natural-player-setting--range">
        <span>
          <strong>Volume</strong>
          <small><output data-natural-volume-output>${volumePercent}%</output></small>
        </span>
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value="${masterVolume}"
          data-natural-setting="volume"
          aria-label="Master volume"
        />
      </label>
      <label class="natural-player-setting natural-player-setting--range">
        <span>
          <strong>Music</strong>
          <small><output data-natural-music-output>${musicPercent}%</output></small>
        </span>
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value="${musicVolume}"
          data-natural-setting="music"
          aria-label="Music volume"
        />
      </label>
      <label class="natural-player-setting natural-player-setting--toggle">
        <span>
          <strong>Reduce motion</strong>
          <small>Minimize interface movement and transitions</small>
        </span>
        <input type="checkbox" data-natural-setting="reduced-motion" ${reducedMotion ? 'checked' : ''} />
      </label>
      <div class="natural-player-settings__head natural-player-settings__subhead">
        <div>
          <strong>Interface &amp; HUD</strong>
          <span>Contextual HUD visibility, navigation and scaling.</span>
        </div>
      </div>
      <label class="natural-player-setting natural-player-setting--select">
        <span>
          <strong>Navigation aids</strong>
          <small>Cycle while walking with <kbd>N</kbd></small>
        </span>
        <select data-natural-setting="hud-nav-mode">
          <option value="full" ${hudPrefs.navigationMode === 'full' ? 'selected' : ''}>Compass &amp; Minimap</option>
          <option value="compass" ${hudPrefs.navigationMode === 'compass' ? 'selected' : ''}>Compass only</option>
          <option value="immersive" ${hudPrefs.navigationMode === 'immersive' ? 'selected' : ''}>Immersive</option>
        </select>
      </label>
      <label class="natural-player-setting natural-player-setting--select">
        <span>
          <strong>Minimap zoom</strong>
          <small>Adjust while walking with <kbd>-</kbd> / <kbd>=</kbd></small>
        </span>
        <select data-natural-setting="hud-map-zoom">
          <option value="close" ${hudPrefs.minimapZoom === 'close' ? 'selected' : ''}>Close</option>
          <option value="standard" ${hudPrefs.minimapZoom === 'standard' ? 'selected' : ''}>Standard</option>
          <option value="wide" ${hudPrefs.minimapZoom === 'wide' ? 'selected' : ''}>Wide</option>
        </select>
      </label>
      <label class="natural-player-setting natural-player-setting--select">
        <span>
          <strong>HUD scale</strong>
          <small>Text and slot sizing</small>
        </span>
        <select data-natural-setting="hud-scale">
          <option value="0.85" ${hudPrefs.scale === 0.85 ? 'selected' : ''}>85%</option>
          <option value="1" ${hudPrefs.scale === 1 ? 'selected' : ''}>100%</option>
          <option value="1.15" ${hudPrefs.scale === 1.15 ? 'selected' : ''}>115%</option>
          <option value="1.25" ${hudPrefs.scale === 1.25 ? 'selected' : ''}>125%</option>
        </select>
      </label>
      <label class="natural-player-setting natural-player-setting--toggle">
        <span>
          <strong>Resource labels &amp; values</strong>
          <small>Display Health, Mana and Stamina percentages</small>
        </span>
        <input type="checkbox" data-natural-setting="hud-resource-numbers" ${hudPrefs.showResourceNumbers ? 'checked' : ''} />
      </label>
      <label class="natural-player-setting natural-player-setting--toggle">
        <span>
          <strong>Auto-hide full resources</strong>
          <small>Fade out vitals outside combat when full</small>
        </span>
        <input type="checkbox" data-natural-setting="hud-auto-hide" ${hudPrefs.autoHideResources ? 'checked' : ''} />
      </label>
      <label class="natural-player-setting natural-player-setting--toggle">
        <span><strong>Show performance counters</strong></span>
        <input type="checkbox" data-natural-setting="metrics" ${metrics ? 'checked' : ''} />
      </label>
      <div class="natural-player-setting">
        <button type="button" data-natural-setting="capture">Hide HUD for screenshots <kbd>F8</kbd></button>
        <small>Press F8 or Escape to show the HUD again.</small>
      </div>
      <div class="natural-controls-hint" aria-label="Essential controls">
        <span><kbd>Drag</kbd> manipulate</span>
        <span><kbd>R</kbd> rotate</span>
        <span><kbd>Ctrl Z</kbd> undo</span>
        <span><kbd>Esc</kbd> cancel</span>
      </div>
    </section>
  `;
}

class NaturalPlayerSettings {
  constructor(root) {
    this.root = root;
    this.settingsPanel = root.querySelector('[data-panel="settings"]');
    const audio = getAudioState();
    const storedMotion = readStoredBoolean(NATURAL_EDITOR_UI_CONFIG.storage.reducedMotionKey);
    this.reducedMotion = storedMotion ?? prefersReducedMotion();
    applyReducedMotion(this.reducedMotion);
    const hudPrefs = readHudPreferences();
    applyHudScaleVariable(hudPrefs.scale);

    this.host = document.createElement('div');
    this.host.innerHTML = settingsMarkup({
      audioEnabled: audio.enabled,
      masterVolume: audio.masterVolume,
      musicVolume: audio.musicVolume,
      reducedMotion: this.reducedMotion,
      metrics: readHudMetricsPreference(),
      hudPrefs,
      difficulty: readDifficulty(DIFFICULTY),
    }).trim();
    this.host = this.host.firstElementChild;

    const intro = this.settingsPanel.querySelector('.natural-settings-intro');
    intro?.after(this.host);
    if (!intro) this.settingsPanel.prepend(this.host);

    this.volume = this.host.querySelector('[data-natural-setting="volume"]');
    this.volumeOutput = this.host.querySelector('[data-natural-volume-output]');
    this.music = this.host.querySelector('[data-natural-setting="music"]');
    this.musicOutput = this.host.querySelector('[data-natural-music-output]');
    this.sound = this.host.querySelector('[data-natural-setting="sound"]');
    this.motion = this.host.querySelector('[data-natural-setting="reduced-motion"]');
    this.navMode = this.host.querySelector('[data-natural-setting="hud-nav-mode"]');
    this.mapZoom = this.host.querySelector('[data-natural-setting="hud-map-zoom"]');
    this.hudScale = this.host.querySelector('[data-natural-setting="hud-scale"]');
    this.resourceNumbers = this.host.querySelector('[data-natural-setting="hud-resource-numbers"]');
    this.difficulty = this.host.querySelector('[data-natural-setting="difficulty"]');
    this.difficultyAbout = this.host.querySelector('[data-natural-difficulty-about]');
    this.autoHide = this.host.querySelector('[data-natural-setting="hud-auto-hide"]');
    this.difficulty.closest('.natural-player-setting').after(...new TalkSettings().element.children);
    this.bind();
  }

  bind() {
    this.host.querySelector('[data-natural-setting="metrics"]').addEventListener('change',event=>writeHudMetricsPreference(event.target.checked));
    this.host.querySelector('[data-natural-setting="capture"]').addEventListener('click',()=>{
      this.root.querySelector('.natural-drawer-close')?.click();
      document.dispatchEvent(new CustomEvent('world:hide-hud'));
    });
    this.difficulty.addEventListener('change', () => writeDifficulty(DIFFICULTY, this.difficulty.value));
    globalThis.addEventListener?.(DIFFICULTY_EVENT, ({ detail }) => {
      this.difficulty.value = detail;
      this.difficultyAbout.textContent = DIFFICULTY.levels[detail].about;
    });
    this.navMode.addEventListener('change', () => writeHudPreferences({ navigationMode: this.navMode.value }));
    this.mapZoom.addEventListener('change', () => writeHudPreferences({ minimapZoom: this.mapZoom.value }));
    this.hudScale.addEventListener('change', () => writeHudPreferences({ scale: Number(this.hudScale.value) }));
    this.resourceNumbers.addEventListener('change', () => writeHudPreferences({ showResourceNumbers: this.resourceNumbers.checked }));
    this.autoHide.addEventListener('change', () => writeHudPreferences({ autoHideResources: this.autoHide.checked }));
    globalThis.addEventListener?.(HUD_PREFERENCES_EVENT, (event) => {
      const prefs = event.detail;
      if (!prefs) return;
      this.navMode.value = prefs.navigationMode;
      this.mapZoom.value = prefs.minimapZoom;
      this.hudScale.value = String(prefs.scale);
      this.resourceNumbers.checked = prefs.showResourceNumbers;
      this.autoHide.checked = prefs.autoHideResources;
    });
    this.sound.addEventListener('change', () => {
      setAudioEnabled(this.sound.checked);
      this.volume.disabled = this.music.disabled = !this.sound.checked;
    });
    this.music.addEventListener('input', () => {
      const value = Number(this.music.value);
      if (setMusicVolume(value)) this.musicOutput.value = `${Math.round(value * 100)}%`;
    });
    this.volume.addEventListener('input', () => {
      const value = Number(this.volume.value);
      if (setMasterVolume(value)) this.volumeOutput.value = `${Math.round(value * 100)}%`;
    });
    this.motion.addEventListener('change', () => {
      this.reducedMotion = this.motion.checked;
      applyReducedMotion(this.reducedMotion);
      writeStoredBoolean(
        NATURAL_EDITOR_UI_CONFIG.storage.reducedMotionKey,
        this.reducedMotion,
      );
    });
    this.volume.disabled = this.music.disabled = !this.sound.checked;
  }
}

function installWhenReady() {
  const root = document.querySelector('#app');
  const settings = root?.querySelector('[data-panel="settings"]');
  if (!settings || !settings.querySelector('.natural-settings-intro')) return false;
  if (settings.querySelector('.natural-player-settings')) return true;
  new NaturalPlayerSettings(root);
  return true;
}

if (!installWhenReady()) {
  const observer = new MutationObserver(() => {
    if (installWhenReady()) observer.disconnect();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
}
