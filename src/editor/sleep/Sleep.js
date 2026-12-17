import { HOURS_PER_DAY, wrapHours } from '../stylized/sky/dayNightCycle.js';

/** Hours one sleeps from an hour of the day, by config/sleep.yaml. */
export function hoursAsleep(hour, { wakeHour, shortest, longest, nap }) {
  const until = wrapHours(wakeHour - hour);
  return until >= shortest && until <= longest ? until : nap;
}

const clock = (hour) => { const minutes = Math.round(wrapHours(hour) * 60) % (HOURS_PER_DAY * 60); return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`; };
const wait = (seconds) => new Promise((done) => { setTimeout(done, seconds * 1000); });

/**
 * A night's sleep: the screen goes dark, the clock goes on, the World Simulator lives through the days since one last
 * slept, and one wakes rested among people as they are by then.
 */
export class Sleep {
  /**
   * @param {object} options
   * @param {object} options.config from config/sleep.yaml
   * @param {?import('../stylized/sky/dayNightCycle.js').DayNightCycle} options.cycle
   * @param {import('../player/PlayerVitals.js').PlayerVitals} options.vitals
   * @param {?import('./WorldSimulatorClient.js').WorldSimulatorClient} options.simulator
   * @param {() => ?string} options.refusal why one cannot sleep here and now, or null
   * @param {{ close: () => Promise<void>, open: () => Promise<void> }} options.eyes
   * @param {(people: object) => void} options.onPeople the simulator's people have changed
   * @param {(notice: object) => void} options.notify for the HUD's banner
   */
  constructor({ config, cycle, vitals, simulator, refusal, eyes, onPeople, notify, pause = wait }) {
    Object.assign(this, { config, cycle, vitals, simulator, refusal, eyes, onPeople, notify, pause });
    this.asleep = false;
    this.lastDay = cycle?.dayCount ?? 0;
  }

  /** The clock goes on, unless the sky is held on a look chosen by hand. @returns {number} days since one last slept */
  #passNight() {
    const { cycle, config } = this;
    if (!cycle || cycle.paused) return 1;
    cycle.passHours(hoursAsleep(cycle.hour, config));
    const days = cycle.dayCount - this.lastDay;
    this.lastDay = cycle.dayCount;
    return Math.max(1, Math.floor(days));
  }

  /** @returns {Promise<boolean>} whether one slept */
  async begin() {
    if (this.asleep) return false;
    const why = this.refusal();
    if (why) { this.notify({ kind: 'system', title: why }); return false; }
    this.asleep = true;
    try {
      await this.eyes.close();
      const days = this.#passNight(), [lived] = await Promise.all([this.simulator?.advance(days) ?? null, this.pause(this.config.dark)]);
      if (lived) this.onPeople(lived.people);
      this.vitals.revive();
      this.notify(this.#morning(lived));
    } finally {
      this.asleep = false;
      await this.eyes.open();
    }
    return true;
  }

  #morning(lived) {
    const hour = this.cycle && !this.cycle.paused ? `You slept until ${clock(this.cycle.hour)}` : 'You slept';
    if (!lived) return { kind: 'world-event', title: hour, subtitle: this.simulator ? 'The World Simulator is not running. Its people stayed as they were.' : '' };
    const { date: { dayOfMonth, month, year }, news } = lived;
    return { kind: 'world-event', eyebrow: hour, title: `Day ${dayOfMonth} of month ${month}, ${year}`, subtitle: news.join(' · '), durationMs: news.length ? 6500 : undefined };
  }
}
