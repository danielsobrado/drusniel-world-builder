import talkConfig from '../../../config/talk.yaml?compiled';
import { TalkStore } from './core/TalkStore.js';
import { gigabytes } from './gigabytes.js';

/** The player's switch for talking with townspeople, and a way to give its download's space back. */
export class TalkSettings {
  constructor({ config = talkConfig, store = new TalkStore({ config }) } = {}) {
    this.store = store;
    const { name, downloadMB, memoryMB } = config.model;
    this.element = document.createElement('div');
    this.element.innerHTML = `
      <label class="natural-player-setting natural-player-setting--toggle">
        <span>
          <strong>Talk to townspeople</strong>
          <small>People with a name answer you through a language model on your graphics card. It is heavy: a download of about ${gigabytes(downloadMB)} (${name}), asked for at your first talk, and about ${gigabytes(memoryMB)} of graphics memory while you talk.</small>
        </span>
        <input type="checkbox" data-natural-setting="talk" />
      </label>
      <div class="natural-player-setting" data-talk-download hidden>
        <small>The language model is kept in this browser.</small>
        <button type="button" data-natural-setting="talk-remove">Remove download</button>
      </div>`;
    this.toggle = this.element.querySelector('[data-natural-setting="talk"]');
    this.download = this.element.querySelector('[data-talk-download]');
    this.toggle.checked = store.enabled;
    this.toggle.addEventListener('change', () => store.setEnabled(this.toggle.checked));
    this.element.querySelector('[data-natural-setting="talk-remove"]').addEventListener('click', async () => {
      await store.removeDownload();
      await this.refresh();
    });
    store.subscribe(() => void this.refresh());
    void this.refresh();
  }

  /** A download can be removed once talk is off, since only then is nobody using it. */
  async refresh() {
    this.download.hidden = this.toggle.checked || !await this.store.holdsAnything();
  }
}
