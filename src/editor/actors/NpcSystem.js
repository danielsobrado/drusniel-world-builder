import * as THREE from 'three';
import { createSeededRandom } from '../wildlife/math.js';
import { MOOD, goTowards, instinct, turnTo } from '../creatures/instinct.js';
import { swing } from '../combat/swing.js';
import { PerfCounters } from '../performance/qa/PerfCounters.js';

const ARRIVE_DISTANCE = 1.5, TURN_RATE = 6;
/** Metres between the points at which a look is tested. */
const LOOK_STEP = 2;
/** How many times as fast as they walk somebody runs. */
const HASTE = 3.2;
/** How far to one side of straight back somebody gives way, in radians, so that two who meet pass each other. */
const PASS = 0.7;
/** Seconds a body takes to go, and the half width of somebody as a share of their height. */
const FADES = 1.5, GIRTH = 0.2;

/** Where the residents of a bounded manifest are and what they are about: they wander, meet, run and fight. `MadePeople` draws them. */
export class NpcSystem {
  /** @param {{ scene: THREE.Object3D, terrainView: object, made: import('../people/made/MadePeople.js').MadePeople, canStand?: Function, footing?: Function, combat?: ?object }} options */
  constructor({ scene, terrainView, made, canStand = () => true, footing = () => null, combat = null }) {
    Object.assign(this, { scene, terrainView, canStand, footing, combat, made });
    this.entries = new Map(); this.pending = new Map(); this.desired = new Map();
    this.failed = new Set(); this.disposed = false;
    this.root = new THREE.Group(); this.root.name = 'settlement-residents'; scene.add(this.root);
    // One group for the people of all towns.
    if (made.group) this.root.add(made.group);
  }
  setManifest(records) {
    const manifest = this.combat ? records.filter(({ id }) => !this.combat.isBuried(id) || this.entries.get(id)?.vigour?.slain) : records;
    const next = new Map(manifest.map(record => [record.id, record]));
    for (const id of this.failed) if (this.desired.get(id)?.kind !== next.get(id)?.kind) this.failed.delete(id);
    this.desired = next;
    for (const [id, entry] of this.entries) {
      if (this.desired.get(id)?.kind !== entry.record.kind) this.remove(id, entry);
    }
    this.made.retain(manifest);
    for (const record of manifest) {
      // The same person, on another day: what they do and have on their mind may have changed.
      const known = this.entries.get(record.id);
      if (known) known.record = record;
      if (this.entries.has(record.id) || this.pending.has(record.id) || this.failed.has(record.id)) continue;
      // At most two preparations join the queue in a frame.
      if (this.pending.size >= 2) break;
      const current = () => !this.disposed && this.pending.get(record.id) === task
        && this.desired.get(record.id)?.kind === record.kind;
      const task = this.made.load(record).then(town => {
        if (!current()) return;
        // `made` has said why.
        if (town) this.spawn(this.desired.get(record.id), town); else this.failed.add(record.id);
      }).catch(error => {
        if (current()) { this.failed.add(record.id); console.warn('Resident unavailable.', error); }
      }).finally(() => {
        if (this.pending.get(record.id) === task) this.pending.delete(record.id);
      });
      this.pending.set(record.id, task);
    }
  }
  spawn(record, town) {
    const walker = this.made.add(record, town), root = new THREE.Group(), { height } = walker;
    root.name = record.id; this.root.add(root);
    const entry = { record, walker, root, x: record.x, z: record.z,
      random: createSeededRandom(record.seed), wait: 1, leg: 0, walks: 0, definition: { targetHeight: height },
      target: { x: record.x, z: record.z }, speed: height * 0.7 };
    if (record.hostile && this.combat) Object.assign(entry, { name: record.person?.name ?? record.professionTitle, radius: height * GIRTH, height, vigour: this.combat.vigour(record.hostile.life) });
    this.entries.set(record.id, entry); this.place(entry);
  }
  /** Dry ground clear of buildings the whole way, sampled at least every three metres. */
  clearPath(entry, target) {
    const steps = Math.max(6, Math.ceil(Math.hypot(target.x - entry.x, target.z - entry.z) / 3));
    for (let step = 0; step <= steps; step++) {
      const t = step / steps, x = entry.x + (target.x - entry.x) * t, z = entry.z + (target.z - entry.z) * t;
      const height = this.terrainView.getCanonicalHeight(x, z);
      if (!Number.isFinite(height) || !this.canStand(x, z)) return false;
      const water = this.terrainView.getCanonicalWater?.(x, z);
      if (water?.coverage > 0.5 && water.surfaceHeight > height + 0.2) return false;
    }
    return true;
  }
  pickTarget(entry) {
    const { record, random } = entry;
    // A named resident's route: every third walk crosses to the next place on it (work, then the square, and back).
    if (record.route?.length > 1 && entry.walks++ % 3 === 2) {
      const leg = (entry.leg + 1) % record.route.length, point = record.route[leg];
      const target = { x: point.x + (random() - 0.5) * 2, z: point.z + (random() - 0.5) * 2 };
      if (this.clearPath(entry, target)) { entry.leg = leg; return target; }
    }
    const centre = record.route?.[entry.leg] ?? record;
    const spacing = entry.walker.meetingMeters;
    if (spacing) {
      const job = entry.leg ? 'buy' : entry.walker.still;
      const partner = job === 'buy' ? 'sell' : job === 'guard' ? 'guard' : null;
      if (partner) for (const other of this.entries.values()) {
        if (other === entry || other.walker.crowd !== entry.walker.crowd || other.walker.still !== partner || other.leg) continue;
        const distance = Math.hypot(entry.x - other.x, entry.z - other.z);
        if (distance <= spacing || distance / entry.speed >= other.wait || Math.hypot(other.x - other.target.x, other.z - other.target.z) > ARRIVE_DISTANCE) continue;
        const x = other.x + (entry.x - other.x) * spacing / distance;
        const z = other.z + (entry.z - other.z) * spacing / distance;
        if (Math.hypot(x - centre.x, z - centre.z) <= record.wander && this.clearPath(entry, { x, z })) return { x, z, meeting: true };
      }
    }
    for (let i = 0; i < 16; i++) {
      const angle = random() * Math.PI * 2, radius = Math.sqrt(random()) * record.wander;
      const target = { x: centre.x + Math.cos(angle) * radius, z: centre.z + Math.sin(angle) * radius };
      if (this.clearPath(entry, target)) return target;
    }
    return { x: entry.x, z: entry.z };
  }
  standsOn(x, z) {
    const height = this.terrainView.getCanonicalHeight(x, z);
    if (!Number.isFinite(height) || !this.canStand(x, z)) return false;
    const water = this.terrainView.getCanonicalWater?.(x, z);
    return !(water?.coverage > 0.5 && water.surfaceHeight > height + 0.2);
  }
  /** Those who let no one near (`record.hostile`) leave their day for a stranger. Whether one is at it. */
  confront(entry, stranger, step) {
    const { record, vigour } = entry;
    if (!record.hostile) return false;
    const nature = entry.nature ??= { temper: 'fierce', wander: record.wander, ...record.hostile };
    entry.mood = instinct(entry.mood, vigour ? this.combat.roused(nature, vigour) : nature, {
      person: stranger ? Math.hypot(stranger.x - entry.x, stranger.z - entry.z) : Infinity,
      personFromHome: stranger ? Math.hypot(stranger.x - record.x, stranger.z - record.z) : Infinity,
      fromHome: Math.hypot(entry.x - record.x, entry.z - record.z),
    });
    if (vigour && swing(entry, entry.mood === MOOD.menace, nature.blow[1], this.combat, step) && this.combat.reaches(stranger, entry.root.position)) this.combat.blow(nature.blow[0], entry.name);
    if (entry.mood === MOOD.calm) return false;
    entry.prowl ??= { prey: {} };
    const mover = Object.assign(entry.prowl, { x: entry.x, z: entry.z, yaw: entry.root.rotation.y });
    if (entry.mood === MOOD.menace) turnTo(mover, Math.atan2(stranger.x - entry.x, stranger.z - entry.z), step);
    else if (entry.mood === MOOD.chase) goTowards(mover, Object.assign(mover.prey, { x: stranger.x, z: stranger.z }), entry.speed * HASTE, step, (x, z) => this.standsOn(x, z));
    else goTowards(mover, record, entry.speed * 1.4, step, (x, z) => this.standsOn(x, z));
    entry.x = mover.x; entry.z = mover.z; entry.root.rotation.y = mover.yaw;
    // Their day begins again where they end up.
    entry.target = { x: entry.x, z: entry.z };
    return true;
  }
  /** Somebody slain lies where they fell, and then is gone. */
  lie(entry, step) {
    const { vigour: { fallen } } = entry, { lies } = this.combat.config.foes;
    if (fallen > lies + FADES) { this.remove(entry.record.id, entry); return; }
    this.place(entry);
    this.made.move(entry.walker, { position: entry.root.position, yaw: entry.root.rotation.y }, 0, step, { fallen, shown: Math.min(1, (lies + FADES - fallen) / FADES) });
  }
  /** Those who can be fought, for `Combat`. */
  * foes() {
    for (const entry of this.entries.values()) if (entry.vigour) yield entry;
  }
  /** Whether a straight look from one point to another, at the height of the eyes, meets neither hill nor house. */
  sees(from, to, eyes) {
    const heightAt = (x, z) => this.terrainView.getCanonicalHeight(x, z);
    const start = heightAt(from.x, from.z) + eyes, end = heightAt(to.x, to.z) + eyes, steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / LOOK_STEP);
    for (let step = 1; step < steps; step += 1) {
      const t = step / steps, x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t;
      if (heightAt(x, z) > start + (end - start) * t || !this.canStand(x, z)) return false;
    }
    return true;
  }
  /** Ids of the people with a name who can see the player where they are, but for the one just slain. */
  witnesses({ record: { id: slain } }, metres, eyes) {
    const { stranger } = this, seen = [];
    if (!stranger) return seen;
    for (const entry of this.entries.values()) {
      const { record, vigour } = entry;
      if (!record.person || vigour?.slain || record.id === slain || Math.hypot(entry.x - stranger.x, entry.z - stranger.z) > metres) continue;
      if (this.sees(entry, stranger, eyes)) seen.push(record.id);
    }
    return seen;
  }
  /** Nobody stands in another: both give way, each to the same side and no faster than they walk, over ground they can stand on. */
  giveWay(entry, step) {
    if (entry.target.meeting) return;
    for (const other of this.entries.values()) {
      if (other === entry || other.vigour?.slain) continue;
      const x = entry.x - other.x, z = entry.z - other.z, distance = Math.hypot(x, z), over = GIRTH * (entry.definition.targetHeight + other.definition.targetHeight) - distance;
      if (over < 0.01) continue;
      const way = (distance > 0.01 ? Math.atan2(x, z) : entry.record.seed) + PASS, gone = Math.min(over, entry.speed * step);
      const to = { x: entry.x + Math.sin(way) * gone, z: entry.z + Math.cos(way) * gone };
      if (this.standsOn(to.x, to.z)) Object.assign(entry, to);
    }
  }
  place(entry) {
    const position = this.terrainView.floatingOrigin.toRender(entry.x, entry.z);
    entry.root.position.set(position.x, this.footing(entry.x, entry.z) ?? this.terrainView.getCanonicalHeight(entry.x, entry.z), position.z);
    entry.position = entry.root.position;
  }
  /** @param {?{ x: number, z: number }} [stranger] the player in canonical metres, where they walk the world themselves */
  update(dt, camera, stranger = null) {
    this.stranger = stranger;
    const step = Math.min(Math.max(dt, 0), 0.1);
    for (const entry of this.entries.values()) {
      entry.vigour?.pass(step);
      if (entry.vigour?.slain) { this.lie(entry, step); continue; }
      const dx = entry.target.x - entry.x, dz = entry.target.z - entry.z, distance = Math.hypot(dx, dz);
      const from = { x: entry.x, z: entry.z }, roused = this.confront(entry, stranger, step);
      if (!roused && entry.listening) {
        const mover = { yaw: entry.root.rotation.y };
        turnTo(mover, Math.atan2(entry.listening.x - entry.x, entry.listening.z - entry.z), step);
        entry.root.rotation.y = mover.yaw;
      }
      else if (!roused && distance <= (entry.target.meeting ? 0 : ARRIVE_DISTANCE)) {
        entry.wait -= step;
        if (entry.wait <= 0) { entry.target = this.pickTarget(entry); entry.wait = (entry.walker.stopSeconds ?? 1) + entry.random() * 3; }
      } else if (!roused) {
        const advance = Math.min(distance, entry.speed * step);
        if (advance === distance) { entry.x = entry.target.x; entry.z = entry.target.z; }
        else { entry.x += dx / distance * advance; entry.z += dz / distance * advance; }
        const heading = Math.atan2(dx, dz), turn = Math.atan2(Math.sin(heading - entry.root.rotation.y), Math.cos(heading - entry.root.rotation.y));
        entry.root.rotation.y += turn * Math.min(1, TURN_RATE * step);
      }
      this.giveWay(entry, step);
      this.place(entry);
      this.made.move(entry.walker, { position: entry.root.position, yaw: entry.root.rotation.y }, Math.hypot(entry.x - from.x, entry.z - from.z), step, { leg: entry.leg, swing: entry.mood === MOOD.menace ? entry.swing : null, struck: entry.vigour?.struck });
    }
    this.made.update(step, camera);
    PerfCounters.set('residentNpcCount', this.entries.size);
  }
  shiftWorld() { for (const entry of this.entries.values()) this.place(entry); }
  clear() { for (const [id, entry] of this.entries) this.remove(id, entry); this.desired.clear(); this.failed.clear(); this.pending.clear(); this.made.retain([]); }
  remove(id, entry) {
    if (entry.vigour?.slain) this.combat.bury(id);
    this.made.remove(entry.walker); entry.root.removeFromParent(); this.entries.delete(id);
  }
  dispose() { this.disposed = true; this.clear(); this.made.dispose(); this.root.removeFromParent(); }
}
