import './talk.css';
import { OBSTACLE } from './core/talkSupport.js';
import { TALK } from './core/TalkSession.js';
import { gigabytes } from './gigabytes.js';

const OBSTACLES = Object.freeze({
  [OBSTACLE.graphics]: 'Talk isn’t available here: this browser or graphics card can’t run the language model.',
  [OBSTACLE.space]: 'Talk isn’t available: this browser has too little free space for the language model.',
});
const PLAIN = 'Answers come from a language model and may be wrong. Nothing said here changes the world.';

function element(tag, className, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function button(text, onClick, className = 'talk-panel__button') {
  const node = element('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/** The conversation as the player sees it. Whatever the model says is set as text, never as markup. */
export class TalkPanel {
  /**
   * @param {object} options
   * @param {HTMLElement} options.parent
   * @param {object} options.config config/talk.yaml
   * @param {() => void} options.onAgree to the download
   * @param {(text: string) => void} options.onSay
   * @param {() => void} options.onClose
   */
  constructor({ parent, config: { model, conversation }, onAgree, onSay, onClose }) {
    this.model = model;
    this.element = element('section', 'talk-panel');
    this.element.hidden = true;
    this.element.setAttribute('role', 'dialog');
    this.name = element('strong', 'talk-panel__name');
    this.trade = element('span', 'talk-panel__trade');
    const head = element('header', 'talk-panel__head');
    head.append(this.name, this.trade, button('Close', onClose));

    this.log = element('div', 'talk-panel__log');
    this.log.setAttribute('role', 'log');
    this.notice = element('p', 'talk-panel__notice');
    this.notice.setAttribute('role', 'status');
    this.bar = element('progress', 'talk-panel__progress');
    this.agree = button('Download and talk', onAgree);

    this.input = element('input', 'talk-panel__input');
    Object.assign(this.input, { type: 'text', maxLength: conversation.longest, placeholder: 'Say something', autocomplete: 'off' });
    this.input.setAttribute('aria-label', 'Say something');
    this.send = element('button', 'talk-panel__button', 'Say');
    this.send.type = 'submit';
    this.form = element('form', 'talk-panel__form');
    this.form.append(this.input, this.send);
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (this.send.disabled || !this.input.value.trim()) return;
      const said = this.input.value;
      this.input.value = '';
      onSay(said);
    });
    this.element.append(head, this.log, this.notice, this.bar, this.agree, this.form, element('small', 'talk-panel__plain', PLAIN));
    // What is typed here is for nobody but the panel.
    this.element.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') onClose();
    });
    this.element.addEventListener('keyup', (event) => event.stopPropagation());
    parent.append(this.element);
  }

  /** @param {{ name: string, trade: string, greeting: string }} person */
  open({ name, trade, greeting }) {
    this.name.textContent = name;
    this.trade.textContent = trade;
    this.element.setAttribute('aria-label', `Talk with ${name}`);
    this.greeting = greeting;
    this.input.value = '';
    this.element.hidden = false;
  }

  close() {
    this.element.hidden = true;
    this.log.replaceChildren();
  }

  #notice({ state, obstacle, progress, loaded }) {
    const { name, licence, source, downloadMB, memoryMB } = this.model;
    switch (state) {
      case TALK.checking: return 'One moment…';
      case TALK.consent: return `To answer you, the game needs a language model: ${name} (${licence}), a download of about ${gigabytes(downloadMB)} from ${source}. `
        + `It runs on your graphics card and takes about ${gigabytes(memoryMB)} of its memory while you talk. What you type stays on this computer. You can remove the download in Settings.`;
      case TALK.loading: return `Preparing to talk: ${Math.round(progress * 100)}%`;
      case TALK.unavailable: return OBSTACLES[obstacle];
      case TALK.failed: return loaded ? 'The language model stopped. Close this and try again; other programs may be using the graphics card.'
        : 'The language model could not be loaded. Check your connection, close this and try again.';
      default: return '';
    }
  }

  /** @param {import('./core/TalkSession.js').TalkSession} session */
  show(session) {
    const { state, lines, speaking, progress } = session, talking = state === TALK.ready || state === TALK.answering;
    const said = [this.greeting && { role: 'assistant', content: this.greeting }, ...lines, state === TALK.answering && { role: 'assistant', content: speaking || '…' }].filter(Boolean);
    this.log.replaceChildren(...said.map(({ role, content }) => element('p', `talk-panel__line talk-panel__line--${role}`, content)));
    this.log.scrollTop = this.log.scrollHeight;
    this.notice.textContent = this.#notice(session);
    this.notice.hidden = talking;
    this.bar.hidden = state !== TALK.loading;
    this.bar.value = progress;
    this.agree.hidden = state !== TALK.consent;
    this.send.disabled = state !== TALK.ready;
    const appears = this.form.hidden && talking;
    this.form.hidden = !talking;
    if (appears) this.input.focus();
  }

  dispose() {
    this.element.remove();
  }
}
