import './talk.css';
import { TALK, talkNotice } from '../../labs/talk.js';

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
   * @param {object} options.config `TALK_CONFIG` of the Population Simulator
   * @param {() => void} options.onAgree to the download
   * @param {(text: string) => void} options.onSay
   * @param {() => void} options.onClose
   */
  constructor({ parent, config, onAgree, onSay, onClose }) {
    const { conversation, words } = config;
    this.config = config;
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
    this.agree = button(words.agree, onAgree);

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
    this.element.append(head, this.log, this.notice, this.bar, this.agree, this.form, element('small', 'talk-panel__plain', words.plain));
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

  /** @param {import('../../labs/talk.js').TalkSession} session */
  show(session) {
    const { state, lines, speaking, progress } = session, talking = state === TALK.ready || state === TALK.answering;
    const said = [this.greeting && { role: 'assistant', content: this.greeting }, ...lines, state === TALK.answering && { role: 'assistant', content: speaking || '…' }].filter(Boolean);
    this.log.replaceChildren(...said.map(({ role, content }) => element('p', `talk-panel__line talk-panel__line--${role}`, content)));
    this.log.scrollTop = this.log.scrollHeight;
    this.notice.textContent = talkNotice(session, this.config);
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
