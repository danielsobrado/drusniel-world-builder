import { Mesh, Quaternion, Vector3 } from 'three/webgpu';
import { Lump, MinedRock } from './MinedRock.js';
import { PieceFeed } from './PieceFeed.js';
import { groundObstacle, rockObstacle } from './RubbleGround.js';

const MOST_CONTACTS = 10;
/** Frames between two looks at whether a view draws a rock again that mining draws. */
const HIDE_EVERY = 8;
/** Rocks this near to one that breaks stop its pieces, in metres; so many of them at most. */
const AROUND = 9;
const MOST_AROUND = 10;
/** Most seconds of a frame, or a long one would throw the pieces about. */
const MOST_ELAPSED = 0.05;
const PLAYER = Object.freeze({ kind: 'capsule', half: 0.55, radius: 0.35 });
const UP = new Vector3(0, 1, 0);
const numbers = ({ x, y, z }) => [x, y, z];
const poseOf = ({ position, quaternion }) => ({ position: numbers(position), rotation: quaternion.toArray() });

/**
 * Rocks that are struck, and what becomes of them: cracks that run with the damage, pieces that come loose, fall and can
 * be struck again, down to those that are picked up. The flow is that of the Stone Lab's own mining (src/mine/MineMode.ts).
 */
export class Rubble {
  rocks = new Map();
  lumps = new Map();
  #flights = [];
  #fading = new Set();
  #running = null;
  #ground = null;
  #clock = 0;
  #row = 0;
  #frames = 0;

  /**
   * @param {object} parts
   * @param {(x: number, z: number) => number} parts.heightAt ground in the space of mining
   * @param {(worth: Record<string, number>) => void} parts.onWon
   * @param {(target: object) => void} parts.onBroken a rock of the world is gone
   * @param {(target: object) => void} parts.onStanding mining no longer draws this one, which still stands
   */
  constructor({ lab, looks, builder, animator, effects, group, frame, heightAt, targetsNear, settings, onWon, onBroken, onStanding }) {
    Object.assign(this, { lab, looks, builder, animator, effects, group, frame, heightAt, targetsNear, settings, onWon, onBroken, onStanding });
    this.config = lab.MINING_CONFIG;
  }

  get pieces() { return [...this.lumps.values()].filter(({ shard }) => shard); }

  /** The rock behind a target, with its veins laid over it from now on. */
  open(target) {
    let rock = this.rocks.get(target.id);
    if (!rock) {
      rock = new MinedRock(this.lab, this.looks, target, this.frame);
      this.rocks.set(rock.id, rock);
      this.#place(rock.lump);
      this.looks.prepare(rock, this.group);
    }
    return rock;
  }

  /** Forget a rock that was only looked at. */
  close(rock) {
    if (rock.damage.work > 0 || rock.lump.feed) return;
    this.#drop(rock.lump);
    this.rocks.delete(rock.id);
  }

  #place(lump) {
    this.lumps.set(lump.key, lump);
    this.group.add(lump.mesh);
    return lump;
  }

  #drop(lump) {
    lump.drop();
    this.lumps.delete(lump.key);
  }

  damageOf(lump) { return lump.shard ? lump.damage ?? this.lab.NO_DAMAGE : lump.rock.damage; }

  progress(lump) { return Math.min(1, this.damageOf(lump).work / this.lab.workToBreak(lump.solid)); }

  #strikeOf({ point, way }, tool) { return { point: numbers(point), direction: numbers(way), tool, force: this.config.tools[tool].work }; }

  /** Begin on the pieces while the tool is still in the air: they depend on the first blow alone. */
  foresee(hit, tool) {
    this.#settle(hit.lump.position);
    this.#foresee(hit.lump, this.#strikeOf(hit, tool));
  }

  #foresee(lump, strike) {
    if (lump.feed) return;
    const { damage, glanced } = this.lab.strikeRock(lump.solid, this.damageOf(lump), strike, []);
    if (glanced) return;
    lump.feed = new PieceFeed({ lab: this.lab, builder: this.builder, solid: lump.solid });
    lump.feed.ask(damage);
  }

  /** The physics round a place; what lay round another one is picked up. */
  #settle(at) {
    if (this.#ground && Math.hypot(at.x - this.#ground.x, at.z - this.#ground.z) < this.settings.ground.half * 0.6) return;
    for (const lump of this.pieces) lump.pickup ? this.collect(lump) : this.#drop(lump);
    for (const { lump } of this.rocks.values()) lump.held = false;
    this.#running?.dispose();
    this.#ground = { x: at.x, z: at.z };
    this.#running = this.animator.begin({ shards: [], surroundings: [groundObstacle(this.heightAt, at, this.settings.ground)] });
  }

  #around(rock) {
    return this.targetsNear(rock.target.at, AROUND).filter(({ id }) => id !== rock.id).slice(0, MOST_AROUND).map((target) => rockObstacle(target, this.frame));
  }

  /** The tool lands. @returns {{ glanced?: string }} the material that was too hard for it */
  land(hit, tool, impact) {
    const { lump } = hit, { rock } = lump, { MATERIAL_CONFIG } = this.lab;
    if (!this.lumps.has(lump.key) || lump.waiting) return {};
    if (lump.pickup) { this.collect(lump); return {}; }
    const point = lump.toWorld(hit.point), normal = hit.normal.clone().applyQuaternion(lump.quaternion), way = hit.way.clone().applyQuaternion(lump.quaternion);
    if (MATERIAL_CONFIG.tools[tool].tier < MATERIAL_CONFIG.materials[lump.solid.material].tier) {
      this.effects.glance({ material: rock.kind, point, normal, way });
      return { glanced: rock.kind };
    }
    const blow = { strike: this.#strikeOf(hit, tool), impact };
    this.#settle(lump.position);
    this.#foresee(lump, blow.strike);
    this.effects.blow({ tool, material: rock.host, share: this.progress(lump), impact, point, normal, way });
    if (lump.loose) this.#running.strike(lump.key, blow);
    lump.state.mark(hit.point.clone().add(lump.origin), this.config.tools[tool].mark);
    const breaks = this.lab.strikeRock(lump.solid, this.damageOf(lump), blow.strike, []).shards !== undefined;
    // The rock gives way as soon as its pieces are there.
    if (breaks && !lump.feed.done) lump.waiting = blow;
    else this.#take(lump, blow);
    return {};
  }

  #take(lump, blow) {
    const before = this.progress(lump);
    const { damage, shards, yields } = this.lab.strikeRock(lump.solid, this.damageOf(lump), blow.strike, lump.feed?.shards ?? undefined);
    lump.waiting = null;
    if (Object.keys(yields).length) this.onWon(this.#asHost(lump.rock, yields));
    if (lump.shard) lump.damage = damage; else lump.rock.damage = damage;
    if (shards) { this.#shatter(lump, shards.filter((shard) => !lump.gone.includes(shard)), blow); return; }
    const share = this.progress(lump);
    if (Math.floor(share * 6) > Math.floor(before * 6)) {
      this.effects.crack(lump.rock.host, share, lump.position);
      lump.feed?.ask(damage);
      lump.shaken = blow.strike;
    }
    lump.reach = Math.min(1.05, 0.1 + share * this.config.cracks.lead);
  }

  /** What crumbles off a blow is host rock; ore counts in the pieces that carry it. */
  #asHost(rock, yields) { return rock.ore ? { [rock.host]: Object.values(yields).reduce((sum, value) => sum + value, 0) } : yields; }

  /** Mining takes over the drawing of a whole rock, for it is about to lose a piece. */
  #borrow(rock) {
    if (rock.borrowed) return;
    rock.borrowed = true;
    rock.lump.mesh.material = this.looks.stone(rock.kind, rock.layered);
    rock.lump.mesh.castShadow = true;
    rock.target.hide();
  }

  /** Small pieces near the blows drop off a rock that still stands. */
  #spall(lump, { point }) {
    const { from, most, share: small, near } = this.config.spalls, share = this.progress(lump);
    if (share < from || lump.gone.length >= Math.ceil(most * (share - from) / (1 - from))) return;
    const breadth = Math.cbrt(lump.volume), far = ({ center }) => Math.hypot(...center.map((value, axis) => value - point[axis]));
    const [shard] = lump.feed.shards
      .filter((piece) => !lump.gone.includes(piece) && piece.volume < lump.volume * small && far(piece) < near * breadth && this.#aboveGround(lump, piece))
      .sort((one, other) => far(one) - far(other));
    if (!shard) return;
    if (!lump.held) {
      lump.held = true;
      this.#running.add({ shards: lump.feed.shards.filter((piece) => !lump.gone.includes(piece)), held: true, name: `${lump.key}:`, pose: poseOf(lump), surroundings: this.#around(lump.rock) });
    }
    this.#borrow(lump.rock);
    lump.gone.push(shard);
    lump.holed = this.lab.withoutPiece(lump.holed ?? lump.field, shard);
    this.#redraw(lump);
    const { clusters } = lump, [own, left] = clusters ? this.lab.sharedCrystals(clusters, [shard, { mesh: lump.holed.mesh, origin: lump.solid.origin }]) : [];
    this.#release(lump, shard, own);
    lump.wear(left, clusters?.material);
    this.#running.loosen([`${lump.key}:${shard.id}`]);
    this.effects.powder(lump.rock.host, lump.toWorld(new Vector3(...shard.center)), Math.cbrt(shard.volume), 2);
  }

  #aboveGround(lump, { center }) {
    const at = lump.toWorld(new Vector3(...center));
    return at.y > this.heightAt(at.x, at.z);
  }

  #redraw(lump) {
    const { mesh, fresh, distance, arrival } = lump.holed;
    lump.mesh.geometry.dispose();
    lump.mesh.geometry = this.lab.createMinedGeometry({ mesh, fresh, origin: lump.solid.origin }, { cracks: { distance, arrival } });
  }

  #shatter(lump, all, blow) {
    const { rock } = lump, whole = !lump.shard, name = `${lump.key}:`;
    // What lies under the ground stays there.
    const shards = whole ? all.filter((shard) => this.#aboveGround(lump, shard)) : all;
    if (whole) {
      if (!rock.borrowed) rock.target.hide();
      this.onBroken(rock.target);
      this.rocks.delete(rock.id);
    }
    lump.state.setCracks(lump.state.crack.x, Math.cbrt(lump.volume));
    if (lump.held) {
      this.#running.loosen({ name }, blow, poseOf(lump));
      for (const shard of all) if (!shards.includes(shard)) this.#running.remove(name + shard.id);
    } else {
      if (!whole) this.#running.remove(lump.key);
      if (shards.length) this.#running.add({ shards, blow, name, pose: poseOf(lump), surroundings: whole ? this.#around(rock) : [] });
    }
    const middle = lump.position.clone().addScaledVector(UP, whole ? Math.cbrt(lump.volume) * 0.3 : 0);
    const clusters = lump.clusters && shards.length ? this.lab.sharedCrystals(lump.clusters, shards) : [];
    const pieces = shards.map((shard, index) => this.#release(lump, shard, clusters[index]));
    this.effects.burst({
      material: rock.host, volume: lump.volume, middle, floor: this.heightAt(middle.x, middle.z), point: lump.toWorld(new Vector3(...blow.strike.point)),
      way: new Vector3(...blow.strike.direction).applyQuaternion(lump.quaternion),
      pieces: pieces.map((piece) => ({ volume: piece.volume, at: piece.position.clone(), cornerAt: (share) => this.#corner(piece, share) })),
    });
    this.#fading.add(lump.state);
    for (const piece of pieces) this.#fading.add(piece.state);
    this.#drop(lump);
    this.#keepBudget();
  }

  #corner({ shard: { mesh: { positions } }, position, quaternion }, share) {
    return new Vector3().fromArray(positions, Math.floor(share * positions.length / 3) * 3).applyQuaternion(quaternion).add(position);
  }

  /** A piece where it was in the solid that lets go of it; the physics moves it from there. */
  #release(lump, shard, clusters) {
    const { rock } = lump, material = this.looks.stone(rock.kind, rock.layered);
    const mesh = new Mesh(lump.feed.take(shard), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const piece = new Lump({
      key: `${lump.key}:${shard.id}`, rock, solid: shard, shard, mesh, volume: shard.volume, origin: new Vector3(...shard.origin),
      position: lump.toWorld(new Vector3(...shard.center)), state: lump.state.glowing(0),
    });
    piece.quaternion.copy(lump.quaternion);
    piece.loose = true;
    piece.wear(clusters, material);
    piece.pose();
    return this.#place(piece);
  }

  /** Pickups that lie about the longest are gathered when there are too many pieces. */
  #keepBudget() {
    const { pieces } = this, over = pieces.length - this.effects.budget.pieces;
    if (over > 0) pieces.filter(({ pickup }) => pickup).slice(0, over).forEach((lump) => this.collect(lump));
  }

  /** A piece flies to the player, and is theirs. */
  collect(lump) {
    this.#running?.remove(lump.key);
    this.lumps.delete(lump.key);
    this.#flights.push({ lump, speed: new Vector3(0, 2.2, 0) });
    this.effects.pickup(this.#row++);
    this.onWon(lump.rock.worth(this.lab, lump.shard));
  }

  /** @param {Vector3} player chest of the player, in the space of mining */
  update(time, player) {
    const elapsed = Math.min(time, MOST_ELAPSED);
    this.#clock += elapsed;
    this.#keepHidden();
    for (const lump of [...this.lumps.values()]) if (lump.feed) this.#feed(lump);
    this.#simulate(elapsed, player);
    this.#show(elapsed);
    this.#fly(elapsed, player);
  }

  /** Their views write their instances anew at times, which would show these twice. */
  #keepHidden() {
    if (++this.#frames % HIDE_EVERY) return;
    for (const rock of this.rocks.values()) if (rock.borrowed) rock.target.hide();
  }

  #feed(lump) {
    const { feed } = lump;
    feed.advance();
    const cracks = feed.takeCracks();
    if (cracks) {
      lump.field = cracks;
      lump.holed = lump.gone.reduce((field, piece) => this.lab.withoutPiece(field, piece), cracks);
      this.#redraw(lump);
    }
    if (feed.failed) { feed.dispose(); lump.feed = lump.waiting = null; return; }
    if (lump.waiting && feed.done) this.#take(lump, lump.waiting);
    else if (lump.shaken && feed.done && lump.field && !lump.shard) {
      const { shaken } = lump;
      lump.shaken = null;
      this.#spall(lump, shaken);
    }
  }

  #simulate(elapsed, player) {
    const loose = this.pieces;
    if (!this.#running || !loose.length) return;
    this.#running.place({ id: 'player', shape: PLAYER, motion: 'moving', pose: { position: numbers(player), rotation: [0, 0, 0, 1] } });
    const contacts = [...this.#running.step(elapsed)].sort((one, other) => other.impulse - one.impulse).slice(0, MOST_CONTACTS);
    contacts.forEach((contact, index) => {
      const lump = this.lumps.get(contact.id);
      if (lump) this.effects.clatter(lump.rock.host, lump.volume, contact, index < this.config.knocks.heard);
    });
    for (const lump of loose) {
      const pose = this.#running.pose(lump.key);
      if (!pose) continue;
      lump.position.set(...pose.position);
      lump.quaternion.set(...pose.rotation);
      lump.pose();
      lump.age += elapsed;
      // Steep ground ends where the physics does.
      if (lump.position.y < this.heightAt(lump.position.x, lump.position.z) - 4) this.#drop(lump);
      else if (lump.pickup && lump.age > this.settings.rubble.rest && lump.position.distanceTo(player) < this.settings.rubble.pickup) this.collect(lump);
    }
  }

  #show(elapsed) {
    const { pulse } = this.config.pickup, glow = 0.55 + 0.45 * Math.sin(this.#clock * pulse * Math.PI);
    for (const { pickup, state, field, reach, volume } of this.lumps.values()) {
      if (pickup) state.glow.w = glow;
      else if (field && state.crack.x < reach) state.setCracks(this.lab.DEFAULT_PHASES.crack(state.crack.x, reach, elapsed, Math.cbrt(volume)), Math.cbrt(volume));
    }
    for (const state of this.#fading) {
      state.fadeCracks(Math.exp(-elapsed * 4));
      if (state.crack.z <= this.config.cracks.left) this.#fading.delete(state);
    }
  }

  #fly(elapsed, player) {
    const { pull, drag } = this.config.pickup, spin = new Quaternion().setFromAxisAngle(UP, elapsed * 7);
    this.#flights = this.#flights.filter(({ lump, speed }) => {
      const way = player.clone().sub(lump.position), far = way.length();
      speed.addScaledVector(way.normalize(), pull * elapsed).multiplyScalar(Math.exp(-drag * elapsed));
      lump.position.addScaledVector(speed, elapsed);
      lump.quaternion.premultiply(spin);
      lump.pose(Math.min(1, Math.max(0.05, far / 2.2)));
      if (far > Math.max(0.12, speed.length() * elapsed)) return true;
      lump.drop();
      return false;
    });
    if (!this.#flights.length) this.#row = 0;
  }

  dispose() {
    for (const lump of this.lumps.values()) lump.drop();
    for (const { lump } of this.#flights) lump.drop();
    for (const rock of this.rocks.values()) if (rock.borrowed) this.onStanding(rock.target);
    this.lumps.clear();
    this.rocks.clear();
    this.#running?.dispose();
  }
}
