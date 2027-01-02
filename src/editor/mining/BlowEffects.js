import { Color, Vector3 } from 'three/webgpu';

const UP = new Vector3(0, 1, 0);
/** How fast a knock of the camera dies, per second. */
const KICK_FADE = 14;
const DOWN = new Vector3();

/** What a blow throws up and sounds like: the lab's dust, chips, sparks and small stones, its sounds, and the knock in the hands. */
export class BlowEffects {
  /** Seconds for which a blow holds everything still. */
  stop = 0;

  constructor({ lab, group, heightAt, quality, volume, output, calm }) {
    Object.assign(this, { lab, calm });
    this.config = lab.MINING_CONFIG;
    this.budget = this.config.budget[quality];
    this.particles = new lab.MineParticles(this.budget, heightAt, lab.createParticleNodeLooks());
    group.add(this.particles.group);
    this.sound = output ? new lab.MineSound(output) : null;
    this.sound?.set(volume, true);
    this.kick = new Vector3();
    this.sun = new Color();
    this.sky = new Color();
  }

  lightBy({ sunDirectionValue, directional, hemisphere }) {
    this.sun.copy(directional.color).multiplyScalar(directional.intensity / Math.PI);
    this.sky.copy(hemisphere.color).lerp(hemisphere.groundColor, 0.4).multiplyScalar(hemisphere.intensity / Math.PI);
    this.particles.lightBy(sunDirectionValue, this.sun, this.sky);
  }

  /** From -1 on the left to 1 on the right. */
  #panOf(at) { return this.camera ? DOWN.copy(at).add(this.offset).project(this.camera).x * 0.7 : 0; }

  /** @param {Vector3} offset from the space of mining to the scene */
  listen(camera, offset) { this.camera = camera; this.offset = offset; }

  #knock(way, kick, stop) {
    if (this.calm) return;
    this.kick.addScaledVector(way, kick);
    this.kick.y -= kick * 0.5;
    this.stop = Math.max(this.stop, stop);
  }

  blow({ tool, material, share, impact, point, normal, way }) {
    const feel = this.config.tools[tool], look = this.lab.miningLook(material);
    const force = impact.energy / 100, fast = Math.max(1.2, impact.speed * this.config.swing.chipSpeed);
    const spray = { at: point, out: normal, speed: fast, spread: 0.7 };
    this.particles.chip(feel.chips * force, spray, look.fresh, 0.009, 0.02);
    for (let left = feel.chips * force / this.config.swing.stay; left > Math.random(); left -= 1) this.particles.stone({ ...spray, speed: fast * 0.6 }, look.fresh, 0.006 + 0.016 * Math.random() ** 3);
    this.particles.dust(feel.dust * force * look.dust, { ...spray, speed: fast * 0.3 }, look.dustColor, { size: 0.15, hang: 1.1, alpha: 0.32, scatter: 0.03 });
    this.particles.spark(feel.sparks * force * look.spark, { ...spray, speed: fast * 1.4, spread: 0.9 });
    this.sound?.blow(tool, material, share, this.#panOf(point));
    this.#knock(way, feel.kick * force, feel.stop * Math.min(2, force));
  }

  glance({ material, point, normal, way }) {
    const out = way.clone().reflect(normal).normalize();
    this.particles.spark(22, { at: point, out, speed: 5.5, spread: 0.45 });
    this.particles.dust(1, { at: point, out, speed: 0.6, spread: 0.5 }, this.lab.miningLook(material).dustColor, { size: 0.09, hang: 0.6, alpha: 0.2, scatter: 0.01 });
    this.sound?.glance(this.#panOf(point));
    this.#knock(out, 0.006, 0);
  }

  crack(material, share, at) { this.sound?.crack(material, share, this.#panOf(at)); }

  powder(material, at, size, count) {
    const look = this.lab.miningLook(material);
    this.particles.dust(count * look.dust, { at, out: UP, speed: 0.4, spread: 1 }, look.dustColor, { size: 0.1 + 0.35 * size, hang: 1.4, alpha: 0.26, scatter: size * 0.5 });
  }

  /** Two pieces, or a piece and the ground, knock together. */
  clatter(material, volume, { point, speed, impulse }, heard) {
    const { loudest, chips, dust } = this.config.knocks, look = this.lab.miningLook(material);
    const at = new Vector3(...point), force = Math.min(4, impulse / loudest * 10);
    if (heard) this.sound?.knock(material, volume, Math.min(1, impulse / loudest) ** 0.6, this.#panOf(at));
    this.particles.dust(dust * force * look.dust, { at, out: UP, speed: 0.35 + speed * 0.15, spread: 1 }, look.dustColor, { size: 0.12 + 0.3 * Math.cbrt(volume), hang: 1.3, alpha: 0.24, scatter: 0.08 });
    if (speed > 1) this.particles.chip(chips * force, { at, out: UP, speed: speed * 0.6, spread: 1 }, look.fresh, 0.013, 0.05);
  }

  /**
   * A rock comes apart: dust out of its gaps, a skirt of it over the ground, and the small stones it crumbles into.
   *
   * @param {{ volume: number, at: Vector3, corners: (shard: object, vertex: number, out: Vector3) => Vector3 }[]} pieces
   */
  burst({ material, volume, middle, floor, point, way, pieces }) {
    const { break: cfg } = this.config, look = this.lab.miningLook(material), breadth = Math.cbrt(volume);
    for (const piece of pieces) {
      const size = Math.cbrt(piece.volume), out = piece.at.clone().sub(middle).normalize().addScaledVector(UP, 0.7).normalize();
      const at = piece.at.clone().addScaledVector(out, size * 0.75);
      this.particles.dust(cfg.dust * look.dust, { at, out, speed: 1.1, spread: 0.7 }, look.dustColor, { size: cfg.puff * Math.max(0.4, breadth), hang: cfg.hang, alpha: 0.34, scatter: size * 0.7 });
      this.particles.chip(cfg.chips / pieces.length * Math.min(1.5, 0.5 + breadth), { at, out: UP, speed: 1.2, spread: 1 }, look.fresh, 0.014 * Math.max(0.6, breadth), size * 0.7);
    }
    this.#litter({ material, volume, middle, pieces, look, breadth });
    for (let turn = 0; turn < 8; turn += 1) {
      const out = new Vector3(Math.cos(turn * Math.PI / 4), 0.08, Math.sin(turn * Math.PI / 4));
      const at = new Vector3(middle.x, floor + breadth * 0.12, middle.z).addScaledVector(out, breadth * 0.55);
      this.particles.dust(cfg.skirt * breadth * look.dust / 8, { at, out, speed: 1.5, spread: 0.35 }, look.dustColor, { size: cfg.puff * 1.5 * Math.max(0.4, breadth), hang: cfg.hang * 1.25, alpha: 0.26, scatter: breadth * 0.2 });
    }
    this.particles.chip(cfg.chips * 0.3, { at: point, out: way.clone().negate(), speed: 2.6, spread: 0.8 }, look.fresh, 0.014, 0.05);
    this.sound?.shatter(material, volume, this.#panOf(point));
    this.#knock(way, cfg.kick * Math.min(1.2, breadth), cfg.stop);
  }

  #litter({ material, volume, middle, pieces, look, breadth }) {
    const { count, least, largest, speed, budget } = this.config.break.stones;
    const { crumble } = this.lab.MATERIAL_CONFIG.materials[material];
    const stones = Math.min(this.budget.stones * budget, count * Math.sqrt(crumble * volume));
    const whole = pieces.reduce((sum, piece) => sum + piece.volume ** (2 / 3), 0);
    for (const piece of pieces) {
      for (let left = stones * piece.volume ** (2 / 3) / whole; left > Math.random(); left -= 1) {
        const at = piece.cornerAt(Math.random()), out = at.clone().sub(middle).setY(0).normalize().addScaledVector(UP, 0.35);
        // Many crumbs and few stones.
        this.particles.stone({ at, out, speed, spread: 0.8 }, look.fresh, breadth * (least + (largest - least) * Math.random() ** 3.5), Math.random() ** 2 * 0.6);
      }
    }
  }

  pickup(row) { this.sound?.pickup(row); }

  /** @returns {number} the seconds that pass for the rocks */
  pass(seconds) {
    this.stop = Math.max(0, this.stop - seconds);
    return this.stop > 0 ? 0 : seconds;
  }

  advance(time, seconds, camera) {
    if (this.particles.busy) this.particles.advance(time, camera);
    this.kick.multiplyScalar(Math.exp(-seconds * KICK_FADE));
    if (this.kick.lengthSq() > 1e-9) camera.position.add(this.kick);
  }

  dispose() {
    this.particles.dispose();
    this.sound?.dispose();
  }
}
