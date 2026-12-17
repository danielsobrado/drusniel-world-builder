import './sleep.css';
import { GAMEPLAY_OVERLAY } from '../ui/gameplayOverlayConstants.js';

/** As `--sleep-fade` in sleep.css. */
const FADE_MS = 700;
const faded = () => new Promise((done) => { setTimeout(done, FADE_MS); });

/** The eyes of a sleeper: a dark screen, under which nothing can be done. */
export class SleepCurtain {
  /** @param {{ parent: HTMLElement, overlays: import('../ui/GameplayOverlayController.js').GameplayOverlayController }} options */
  constructor({ parent, overlays }) {
    this.overlays = overlays;
    this.element = document.createElement('div');
    this.element.className = 'sleep-curtain';
    this.element.setAttribute('role', 'status');
    this.element.setAttribute('aria-live', 'polite');
    this.element.hidden = true;
    parent.append(this.element);
    // Escape does not wake anybody: the night is short.
    this.unregister = overlays.registerOverlay(GAMEPLAY_OVERLAY.sleep, { onEscape: () => true, onKeyDown: () => true });
  }

  async close() {
    this.overlays.open(GAMEPLAY_OVERLAY.sleep);
    this.element.hidden = false;
    this.element.textContent = 'Sleeping…';
    // Read, so that it fades in from nothing.
    void this.element.offsetWidth;
    this.element.classList.add('is-shut');
    await faded();
  }

  async open() {
    this.overlays.close(GAMEPLAY_OVERLAY.sleep);
    this.element.classList.remove('is-shut');
    await faded();
    this.element.hidden = true;
    this.element.textContent = '';
  }

  dispose() {
    this.unregister();
    this.element.remove();
  }
}
