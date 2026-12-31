import { TalkSession, graphicsObstacle } from '../../labs/talk.js';
import { hudInteractionBus } from '../player/hud/HudInteractionBus.js';
import { GAMEPLAY_OVERLAY } from '../ui/gameplayOverlayConstants.js';

/**
 * Talking with whoever the nameplate names, where the player has turned it on. One conversation at a time; it ends when the
 * panel closes, another overlay opens, the person is no longer there or the setting goes off, and frees the model with it.
 */
export class TownspersonTalk {
  #session = null;
  #release = null;

  /**
   * @param {object} options
   * @param {{ key: string, keyLabel: string }} options.controls config/talk.yaml
   * @param {object} options.config `TALK_CONFIG` of the Population Simulator
   * @param {HTMLElement} options.parent
   * @param {import('../ui/GameplayOverlayController.js').GameplayOverlayController} options.overlays
   * @param {import('../actors/ResidentNameplate.js').ResidentNameplate} options.nameplate
   * @param {import('../../labs/talk.js').TalkStore} options.store
   * @param {(options: object) => import('./TalkPanel.js').TalkPanel} options.createPanel
   * @param {() => object} options.createEngine starts the language model
   * @param {(options: object) => TalkSession} [options.createSession]
   * @param {(model: object) => Promise<?string>} [options.graphics] what keeps this computer from it
   */
  constructor({ controls, config, parent, overlays, nameplate, store, createPanel, createEngine, graphics = graphicsObstacle,
    createSession = (options) => new TalkSession(options) }) {
    Object.assign(this, { controls, config, overlays, nameplate, store, graphics, createEngine, createSession });
    this.available = false;
    this.disposed = false;
    this.panel = createPanel({
      parent, config, onAgree: () => void this.#session?.agree(), onSay: (text) => void this.#session?.say(text), onClose: () => overlays.close(GAMEPLAY_OVERLAY.talk),
    });
    this.unregister = overlays.registerOverlay(GAMEPLAY_OVERLAY.talk, { onOpen: () => this.#begin(), onClose: () => this.#end() });
    this.unsubscribe = store.subscribe((enabled) => void this.setEnabled(enabled));
    void this.setEnabled(store.enabled);
  }

  /** Offers talk on the nameplate, or says there that this computer cannot have it. */
  async setEnabled(enabled) {
    this.enabled = enabled;
    this.available = false;
    if (!enabled) {
      this.overlays.close(GAMEPLAY_OVERLAY.talk);
      this.nameplate.setOffer(null);
      return;
    }
    const obstacle = await this.graphics(this.config.model);
    if (this.disposed || !this.enabled) return;
    this.available = !obstacle;
    this.nameplate.setOffer(obstacle ? { note: 'Talk isn’t available here' } : { action: 'Talk', key: this.controls.keyLabel });
  }

  /** Capture-phase key handler, asked before the way out of a place; returns true when it claimed the key. */
  handleKey(event) {
    if (event.code !== this.controls.key || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return false;
    if (!this.available || this.overlays.isWorldInputBlocked() || !this.nameplate.partner) return false;
    if (hudInteractionBus.current()?.sourceId !== this.nameplate.sourceId) return false;
    event.preventDefault();
    this.overlays.open(GAMEPLAY_OVERLAY.talk);
    return true;
  }

  #begin() {
    const { person, trade } = this.nameplate.partner;
    this.#release = this.nameplate.engage(() => this.overlays.close(GAMEPLAY_OVERLAY.talk));
    this.panel.open({ name: person.name, trade, greeting: person.greeting ?? person.introduction });
    this.#session = this.createSession({ person, config: this.config, store: this.store, createEngine: this.createEngine, onChange: (session) => this.panel.show(session) });
    this.panel.show(this.#session);
    void this.#session.start();
  }

  #end() {
    this.#session?.close();
    this.#session = null;
    this.#release?.();
    this.#release = null;
    this.panel.close();
  }

  dispose() {
    this.disposed = true;
    this.unsubscribe();
    this.unregister();
    this.#end();
    this.panel.dispose();
  }
}
