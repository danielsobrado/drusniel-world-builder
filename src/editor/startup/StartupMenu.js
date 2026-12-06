import './startupMenu.css';
import { STARTUP_QUALITIES, STARTUP_WORLDS, readStartupPreferences, writeStartupPreferences } from './StartupPreferences.js';

const QUALITY_LABELS = { '': 'World default', low: 'Low', balanced: 'Balanced', high: 'High', ultra: 'Ultra' };
const DEFAULT_WORLD_LABELS = { menu: 'Always show this menu', continue: 'Continue', astalor: 'Astalor', demo: 'Demo World' };

const option = (value, label, selected) => `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`;

/**
 * The first screen, shown before any 3D work starts: plain DOM over the loading
 * key art, so it is up at once on any device. Resolves with the player's choice;
 * everything heavy happens after.
 */
export function showStartupMenu({ root = document.body, lastSession, storage = globalThis.localStorage } = {}) {
  const preferences = readStartupPreferences(storage);
  const element = document.createElement('div');
  element.className = 'startup-menu';
  element.setAttribute('role', 'dialog');
  element.setAttribute('aria-label', 'Drusniel World');
  element.innerHTML = `
    <img class="startup-menu__art" alt="" decoding="async" src="/assets/ui/loading-art.webp">
    <div class="startup-menu__scrim"></div>
    <main class="startup-menu__panel">
      <h1 class="startup-menu__title">Drusniel World</h1>
      <nav class="startup-menu__choices" data-role="choices">
        <button type="button" data-choice="continue"${lastSession ? '' : ' disabled'}>
          <strong>Continue</strong><span>${lastSession ? `${STARTUP_WORLDS[lastSession.world].label}${lastSession.pose?.mode === 'player' ? ', where you stood' : ''}` : 'No previous session'}</span>
        </button>
        <button type="button" data-choice="astalor"><strong>Astalor</strong><span>The full Azgaar world</span></button>
        <button type="button" data-choice="demo"><strong>Demo World</strong><span>A small procedural world, quick to load</span></button>
        <button type="button" data-choice="import"><strong>Import World</strong><span>An Azgaar full JSON export</span></button>
        <button type="button" data-choice="settings"><strong>Settings</strong><span>Graphics and startup</span></button>
      </nav>
      <form class="startup-menu__settings" data-role="settings" hidden>
        <label>Graphics quality
          <select name="quality">${STARTUP_QUALITIES.map((q) => option(q, QUALITY_LABELS[q], preferences.quality)).join('')}</select>
        </label>
        <label>Start with
          <select name="defaultWorld">${Object.entries(DEFAULT_WORLD_LABELS).map(([v, l]) => option(v, l, preferences.defaultWorld)).join('')}</select>
        </label>
        <label class="startup-menu__check"><input type="checkbox" name="skipMenu"${preferences.skipMenu ? ' checked' : ''}> Skip this menu next time</label>
        <p class="startup-menu__hint">Open the page with <code>?menu</code> to see this menu again.</p>
        <button type="submit">Done</button>
      </form>
      <input type="file" accept=".json,application/json" data-role="file" hidden>
    </main>`;
  root.append(element);
  const settings = element.querySelector('[data-role="settings"]');
  const choices = element.querySelector('[data-role="choices"]');
  const file = element.querySelector('[data-role="file"]');
  (choices.querySelector('button:not([disabled])'))?.focus();

  return new Promise((resolve) => {
    const finish = (choice) => {
      element.classList.add('is-leaving');
      setTimeout(() => element.remove(), 260);
      resolve(choice);
    };
    choices.addEventListener('click', (event) => {
      const kind = event.target.closest('button[data-choice]')?.dataset.choice;
      if (!kind) return;
      if (kind === 'settings') { settings.hidden = false; choices.hidden = true; settings.querySelector('select')?.focus(); return; }
      if (kind === 'import') { file.click(); return; }
      finish({ kind });
    });
    file.addEventListener('change', () => {
      const [picked] = file.files;
      if (picked) finish({ kind: 'import', file: picked });
    });
    settings.addEventListener('submit', (event) => {
      event.preventDefault();
      const form = new FormData(settings);
      writeStartupPreferences({ quality: form.get('quality'), defaultWorld: form.get('defaultWorld'),
        skipMenu: form.get('skipMenu') === 'on' }, storage);
      settings.hidden = true;
      choices.hidden = false;
      choices.querySelector('button:not([disabled])')?.focus();
    });
  });
}
