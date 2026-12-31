import { createRng } from '../gen/noise.js';

const TAU = Math.PI * 2;
/** Metres a second, slowest and fastest; and metres to two steps. */
const SPEED = [0.95, 1.25], STRIDE = 1.05;
/** Seconds somebody stays where they went. */
const STAY = [4, 16];
/** How fast one turns and takes up or leaves off walking, in shares a second. */
const TURN = 5, EASE = 6;
/** People keep to the right, this far from the middle of a street. */
const LANE = 0.3;
/** How far over a point the ground under it may lie. */
const GROUND = 0.3;
/** Seconds in which somebody goes in at their door or comes out of it. */
const DOORWAY = 0.7;
/** Metres over which people talk, and seconds between looking round for company. */
const TALK = 3.2, MEET_EVERY = 0.5;
/** Hours by which one person is earlier or later than another. */
const LATENESS = 0.8;

const towards = (value, to, share) => value + (to - value) * Math.min(1, share);

/**
 * What the people of a place do: go to their work or about the streets in their hours, and home outside them. It knows
 * ways and hours only; how people look is `LocationResidents`' business.
 */
export class ResidentRoutines {
  #roads = new Map();

  /** @param {{ walks: import('./Walks.js').Walks, people: object[], hour: number }} options `people` as in peopleHold */
  constructor({ walks, people, hour }) {
    this.walks = walks;
    this.people = people.map((record) => {
      const random = createRng(record.seed), late = (random() - 0.5) * LATENESS * 2, pace = SPEED[0] + (SPEED[1] - SPEED[0]) * random();
      const person = { record, random, late, pace, phase: random() * TAU, stride: 0, aside: 0, along: 0, yaw: random() * TAU, x: 0, y: 0, z: 0 };
      const abroad = this.#abroad(person, hour);
      person.here = person.goal = abroad ? record.work?.point ?? this.#pick(person) : record.home;
      person.next = person.here;
      person.shown = Number(abroad);
      person.stay = random() * STAY[1];
      if (record.work) person.yaw = record.work.yaw;
      this.#place(person);
      return person;
    });
  }

  #pick({ record: { haunts, home }, random }) {
    return haunts.length ? haunts[Math.floor(random() * haunts.length)] : home;
  }

  #abroad({ record: { hours }, late }, hour) {
    return !hours || (hour >= hours[0] + late && hour < hours[1] + late);
  }

  /** The next point on the way from `here` to `goal`. */
  #step(here, goal) {
    if (!this.#roads.has(goal)) this.#roads.set(goal, this.walks.towards(goal));
    return this.#roads.get(goal)[here];
  }

  #place(person) {
    const a = this.walks.points[person.here], b = this.walks.points[person.next], length = Math.hypot(b.x - a.x, b.z - a.z), t = length ? person.along / length : 0;
    const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t, right = (by) => [x - Math.cos(person.yaw) * by, z + Math.sin(person.yaw) * by];
    const open = (by) => this.walks.nav.standAt(...right(by), y + GROUND) !== null;
    person.passing = open(LANE * 1.5);
    const side = open(person.aside * LANE) ? person.aside * LANE : 0;
    person.share = t;
    [person.x, person.z] = right(side);
    person.y = y;
  }

  /** @param {number} seconds @param {number} hour */
  update(seconds, hour) {
    this.sinceMet = (this.sinceMet ?? MEET_EVERY) + seconds;
    if (this.sinceMet >= MEET_EVERY) this.#meet();
    for (const person of this.people) this.#advance(person, seconds, hour);
  }

  /** Whoever stands idle turns to the nearest person in reach of a word. */
  #meet() {
    this.sinceMet = 0;
    for (const person of this.people) {
      person.company = null;
      let nearest = TALK;
      if (person.here === person.next) for (const other of this.people) {
        const away = other === person || other.shown < 1 || Math.abs(other.y - person.y) > 1 ? Infinity : Math.hypot(other.x - person.x, other.z - person.z);
        if (away < nearest) { nearest = away; person.company = other; }
      }
    }
  }

  #turn(person, heading, seconds) {
    const turn = heading - person.yaw;
    person.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, TURN * seconds);
  }

  #advance(person, seconds, hour) {
    if (person.listening) {
      this.#turn(person, Math.atan2(person.listening.x - person.x, person.listening.z - person.z), seconds);
      person.stride = towards(person.stride, 0, EASE * seconds);
      person.working = false;
      return;
    }
    const { walks } = this, { record } = person, abroad = this.#abroad(person, hour), standing = person.here === person.next;
    if (standing) {
      person.stay -= seconds;
      if (!abroad) person.goal = record.home;
      else if (record.work) person.goal = record.work.point;
      else if (person.stay <= 0) {
        person.goal = this.#pick(person);
        person.stay = STAY[0] + (STAY[1] - STAY[0]) * person.random();
      }
    }
    const indoors = !abroad && standing && person.here === record.home;
    person.shown = Math.min(1, Math.max(0, person.shown + (indoors ? -1 : 1) * seconds / DOORWAY));
    if (standing && person.here !== person.goal && person.shown === 1) {
      const next = this.#step(person.here, person.goal);
      if (next >= 0) person.next = next;
    }
    const walking = person.here !== person.next;
    if (walking) {
      let distance = person.pace * seconds;
      person.phase = (person.phase + distance / STRIDE * TAU) % TAU;
      while (distance > 0 && person.here !== person.next) {
        const a = walks.points[person.here], b = walks.points[person.next], left = Math.hypot(b.x - a.x, b.z - a.z) - person.along;
        person.heading = Math.atan2(b.x - a.x, b.z - a.z);
        if (distance < left) { person.along += distance; break; }
        distance -= left;
        person.along = 0;
        person.here = person.next;
        if (!abroad) person.goal = record.home;
        if (person.here !== person.goal) person.next = this.#step(person.here, person.goal);
      }
    } else if (record.work && person.here === record.work.point) person.heading = record.work.yaw;
    else if (person.company) person.heading = Math.atan2(person.company.x - person.x, person.company.z - person.z);
    this.#turn(person, person.heading ?? person.yaw, seconds);
    person.stride = towards(person.stride, Number(walking), EASE * seconds);
    // Off the streets there is no room to pass, so one keeps to the middle.
    person.aside = towards(person.aside, Number(walking && person.passing && !walks.narrow.has(person.here) && !walks.narrow.has(person.next)), EASE * 0.5 * seconds);
    person.working = !walking && record.work !== null && person.here === record.work?.point;
    this.#place(person);
  }
}
