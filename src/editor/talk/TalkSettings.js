import { TALK_CONFIG, TalkStore, settingWords } from '../../labs/talk.js';

/** The player's switch for talking with townspeople, and a way to give its download's space back. */
export class TalkSettings {
  constructor({ config = TALK_CONFIG, store = new TalkStore({ config }) } = {}) {
    this.store = store;
    const { title, about, kept, remove } = settingWords(config);
    this.element = document.createElement('div');
    this.element.innerHTML = `
      <label class="natural-player-setting natural-player-setting--toggle">
        <span>
          <strong>${title}</strong>
          <small>${about}</small>
        </span>
        <input type="checkbox" data-natural-setting="talk" />
      </label>
      <div class="natural-player-setting" data-talk-download hidden>
        <small>${kept}</small>
        <button type="button" data-natural-setting="talk-remove">${remove}</button>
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
