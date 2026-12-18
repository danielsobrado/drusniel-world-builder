const SHOWN_MS = 4000, SLAIN_MS = 1600, HURT_MS = 420;

/** Who the player last hit and what life they have left, and a flush at the rim of the screen when the player is hit. */
export class HudFoe {
  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'hud-foe';
    this.element.hidden = true;
    this.name = document.createElement('span');
    this.name.className = 'hud-foe__name';
    this.bar = document.createElement('div');
    this.bar.className = 'hud-foe__track';
    this.bar.setAttribute('role', 'meter');
    this.bar.setAttribute('aria-valuemin', '0');
    this.bar.setAttribute('aria-valuemax', '100');
    this.fill = document.createElement('span');
    this.fill.className = 'hud-foe__fill';
    this.bar.append(this.fill);
    this.element.append(this.name, this.bar);
    this.hurt = document.createElement('div');
    this.hurt.className = 'hud-hurt';
    this.hurt.hidden = true;
    this.timers = { foe: 0, hurt: 0 };
  }

  /** @param {{ name: string, left: number, seen?: number }} foe `left`: share of its life; `seen`: how many saw its end */
  show({ name, left, seen = 0 }) {
    const percent = Math.ceil(left * 100);
    this.name.textContent = percent > 0 ? name : `${name} slain${seen > 0 ? ` · ${seen} saw you` : ''}`;
    this.bar.setAttribute('aria-label', name);
    this.bar.setAttribute('aria-valuenow', String(percent));
    this.fill.style.transform = `scaleX(${left.toFixed(3)})`;
    this.#reveal('foe', this.element, percent > 0 ? SHOWN_MS : SLAIN_MS);
  }

  /** @param {number} share of the player's life that was lost */
  flush(share) {
    this.hurt.style.setProperty('--hurt', String(Math.min(1, 0.35 + share * 3)));
    this.hurt.hidden = true;
    // Read, so that the flush begins anew with every blow.
    void this.hurt.offsetWidth;
    this.#reveal('hurt', this.hurt, HURT_MS);
  }

  #reveal(timer, element, milliseconds) {
    clearTimeout(this.timers[timer]);
    element.hidden = false;
    this.timers[timer] = setTimeout(() => { element.hidden = true; }, milliseconds);
  }

  dispose() {
    for (const timer of Object.values(this.timers)) clearTimeout(timer);
  }
}
