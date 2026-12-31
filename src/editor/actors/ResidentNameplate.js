import { hudInteractionBus } from '../player/hud/HudInteractionBus.js';
import { ResidentMemory } from './ResidentMemory.js';

/** Metres above or below within which somebody is on the same floor. */
const FLOOR = 2;

function line(text, limit = 150) {
  if (!text) return '';
  const first = text.split(/(?<=[.!?])\s/)[0];
  return first.length > limit ? `${first.slice(0, limit - 1)}…` : first;
}

/**
 * The name of the named resident the player stands beside, with their trade and one
 * line: their own introduction at a first meeting, what is on their mind afterwards. Whom
 * the simulator has been told of greets the player as somebody they know, their family has heard
 * of the player, and the family of somebody slain holds it against them (`regard`).
 * Publishes into the shared `hudInteractionBus` when `PlayerHud` is active.
 */
export class ResidentNameplate {
  constructor({ parent, settings, memory = new ResidentMemory() }) {
    Object.assign(this, { settings, memory });
    this.sourceId = 'resident-nameplate';
    this.element = document.createElement('div');
    this.element.className = 'hud-nearby';
    this.element.setAttribute('role', 'status');
    this.element.setAttribute('aria-live', 'polite');
    this.element.hidden = true;
    parent?.append(this.element);
    this.current = null;
    this.before = null;
    this.offer = null;
    this.engaged = null;
  }
  /** Who stands beside the player and can be spoken to; null for nobody and for those who mean harm. */
  get partner() {
    const { entry, person } = this.current ?? {};
    return person && !entry.record.hostile ? { person, trade: entry.record.professionTitle } : null;
  }
  /**
   * What can be done with whoever stands there, or a remark on why not.
   * @param {?{ action?: string, key?: string, note?: string }} offer
   */
  setOffer(offer) {
    this.offer = offer;
    if (this.current && !this.engaged) this.show(this.current.entry);
  }
  /**
   * Keeps whoever stands there with the player, who faces them, until released.
   * @param {() => void} onParted they are no longer there
   * @returns {() => void} releases them
   */
  engage(onParted) {
    const { entry, id } = this.current;
    this.engaged = { entry, id, onParted };
    hudInteractionBus.clear(this.sourceId);
    return () => {
      if (!this.engaged) return;
      this.engaged.entry.listening = null;
      this.engaged = null;
      if (this.current) this.show(this.current.entry);
    };
  }
  /** Those who listen stand still and face whom they listen to. */
  #hold(entries, focus) {
    const { engaged } = this;
    if (focus) for (const entry of entries) {
      if (entry.record.id !== engaged.id) continue;
      if (entry.vigour?.slain || Math.hypot(entry.x - focus.x, entry.z - focus.z) > this.settings.nameplateMeters * 2) break;
      entry.listening = focus;
      engaged.entry = entry;
      return true;
    }
    engaged.onParted();
    return false;
  }
  nearest(entries, focus) {
    let best = null, bestDistance = this.settings.nameplateMeters;
    for (const entry of entries) {
      if (!entry.record.person || entry.vigour?.slain || (Number.isFinite(entry.y) && Number.isFinite(focus.y) && Math.abs(entry.y - focus.y) > FLOOR)) continue;
      const distance = Math.hypot(entry.x - focus.x, entry.z - focus.z);
      if (distance < bestDistance) { best = entry; bestDistance = distance; }
    }
    return best;
  }
  update(entries, focus) {
    if (this.engaged && this.#hold(entries, focus)) return;
    const entry = focus ? this.nearest(entries, focus) : null;
    const person = entry?.record.person ?? null;
    // The same person in a newer export, as after sleeping beside them, is shown anew but not met again.
    if (person === (this.current?.person ?? null)) return;
    const still = person && entry.record.id === this.current?.id;
    this.current = person && { id: entry.record.id, person, entry };
    if (!entry) {
      hudInteractionBus.clear(this.sourceId);
      this.element.hidden = true;
      this.element.replaceChildren();
      return;
    }
    if (!still) this.before = this.memory.remember(entry.record.id);
    this.show(entry);
  }
  show(entry) {
    const { person } = entry.record, { before } = this, { greeting, regard } = person, known = before || regard === 'met' || regard === 'grudge';
    const subtitle = [entry.record.professionTitle, person.workplace].filter(Boolean).join(' · ');
    const said = known ? line(person.hooks?.[0]) || `Seems ${person.mood}.` : line(person.introduction);
    const snippet = [greeting, said].filter(Boolean).join(' ');
    const offer = entry.record.hostile ? null : this.offer;
    const remark = regard === 'grudge' ? 'Holds a grudge against you' : before ? `Met ${before.times + 1} times` : known ? 'Met before' : 'First meeting', footnote = [remark, offer?.note].filter(Boolean).join(' · ');

    if (hudInteractionBus.hasConsumers) {
      this.element.hidden = true;
      hudInteractionBus.publish(this.sourceId, {
        kind: 'npc',
        target: person.name,
        subtitle,
        action: offer?.action,
        key: offer?.key,
        snippet,
        footnote,
      });
      return;
    }

    const name = document.createElement('strong');
    name.textContent = person.name;
    const trade = document.createElement('span');
    trade.className = 'hud-nearby__trade';
    trade.textContent = subtitle;
    const words = document.createElement('p');
    words.textContent = snippet;
    const memory = document.createElement('small');
    memory.textContent = footnote;
    this.element.replaceChildren(name, trade, words, memory);
    this.element.hidden = false;
  }
  dispose() {
    hudInteractionBus.clear(this.sourceId);
    this.element.remove();
  }
}
