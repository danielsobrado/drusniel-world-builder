import { Group, Raycaster, Vector3 } from 'three/webgpu';
import { BlowEffects } from './BlowEffects.js';
import { MinedGoods } from './MinedGoods.js';
import { MinedLooks } from './MinedLooks.js';
import { MiningTool } from './MiningTool.js';
import { OreSeams } from './OreSeams.js';
import { RockTargets } from './RockTargets.js';
import { Rubble } from './Rubble.js';

const loadLab = () => import('../../labs/mining.js');
/** Metres from the eye down to the chest, to which pickups fly. */
const CHEST = 0.45;
/** Metres round the player in which a blow looks for a rock: the largest stands this far from its near side. */
const SEARCH = 9;

/**
 * Mining in the walking world: a tool in hand, a click, and the rock under the crosshair takes the blow. All that needs
 * the Stone Lab is fetched once the player has walked for a moment.
 */
export class Mining {
  #rubble = null;
  #effects = null;
  #seams = null;
  #aim = null;
  #pressed = false;
  #loading = null;
  #frame = { x: 0, z: 0 };
  #walked = 0;

  /**
   * @param {object} parts
   * @param {() => boolean} parts.canStrike whether a click is the world's
   * @param {() => object | null} parts.sky lights of the sky
   * @param {() => AudioNode | null} parts.output
   * @param {(ms: number, camera: object, now: number) => void} parts.raiseArms
   */
  constructor({ surface, terrainView, store, minedRocks, settings, notify, canStrike, sky, output, raiseArms, world, calm = false, load = loadLab }) {
    Object.assign(this, { terrainView, minedRocks, settings, notify, canStrike, sky, output, raiseArms, world, calm, load });
    this.targets = new RockTargets({ surface, terrainView, minedRocks, settings });
    this.tool = new MiningTool({ store, scene: terrainView.scene, settings });
    this.goods = new MinedGoods({ items: settings.items, worth: settings.worth, store, notify });
    this.group = new Group();
    this.group.name = 'mining';
    terrainView.scene.add(this.group);
    this.raycaster = new Raycaster();
    this.raycaster.far = settings.reach;
    this.listeners = new AbortController();
    const { signal } = this.listeners, options = { signal, capture: true };
    globalThis.addEventListener?.('pointerdown', ({ button }) => { if (button === 0 && this.tool.held && this.canStrike()) this.#pressed = true; }, options);
    for (const name of ['pointerup', 'pointercancel', 'blur']) globalThis.addEventListener?.(name, () => { this.#pressed = false; }, options);
  }

  get ready() { return this.#rubble !== null; }

  /** For tests and pictures: strike what the camera looks at. */
  press(down = true) { this.#pressed = down; }

  get state() { return { ready: this.ready, rocks: this.#rubble?.rocks.size ?? 0, pieces: this.#rubble?.pieces.length ?? 0, tool: this.tool.held }; }

  /** For tests and pictures: where the pieces lie, in the scene. */
  pieces() {
    return (this.#rubble?.pieces ?? []).map(({ pickup, volume, rock, position }) => ({ pickup, volume, of: rock.kind, ...position.clone().add(this.group.position) }));
  }

  #load() {
    this.#loading ??= this.load().then(async (lab) => {
      const [builder, animator] = [lab.startRockBuilder(), await lab.startRubble()];
      if (this.listeners.signal.aborted) { builder.dispose(); return; }
      Object.assign(this, { lab, builder, animator, looks: new MinedLooks(lab, (mesh) => this.terrainView.drawPreparation?.register(mesh)) });
      for (const model of this.tool.load(lab)) this.terrainView.drawPreparation?.register(model);
    }).catch((error) => console.warn('Mining could not be loaded.', error));
  }

  #heightAt = (x, z) => this.terrainView.getCanonicalHeight(x + this.#frame.x, z + this.#frame.z);

  /** Begin round the player: nothing is kept of the rocks that were struck elsewhere. */
  #open({ x, z }) {
    this.#close();
    this.#frame = { x: Math.round(x), z: Math.round(z) };
    this.#effects = new BlowEffects({
      lab: this.lab, group: this.group, heightAt: this.#heightAt, quality: this.settings.rubble.quality, volume: this.settings.sound, output: this.output(), calm: this.calm,
    });
    this.terrainView.drawPreparation?.register(this.#effects.particles.group);
    this.#rubble = new Rubble({
      lab: this.lab, looks: this.looks, builder: this.builder, animator: this.animator, effects: this.#effects, group: this.group, frame: this.#frame,
      heightAt: this.#heightAt, targetsNear: ({ x: atX, z: atZ }, reach) => this.targets.near(atX, atZ, reach), settings: this.settings,
      onWon: (worth) => this.goods.add(worth),
      onBroken: ({ id, chunk }) => this.minedRocks.add(id, chunk),
      onStanding: ({ id, chunk }) => this.minedRocks.redraw(id, chunk),
    });
    this.#seams = new OreSeams({ rubble: this.#rubble, targets: this.targets, settings: this.settings.seams });
  }

  #close() {
    this.#aim = null;
    this.#rubble?.dispose();
    this.#effects?.dispose();
    this.#rubble = this.#effects = this.#seams = null;
  }

  /** What lies under the crosshair within reach of the eye. */
  #look(eye, direction) {
    const canonical = eye.clone().add(new Vector3(this.#frame.x, 0, this.#frame.z));
    const rock = this.targets.cast(this.targets.near(canonical.x, canonical.z, SEARCH), canonical, direction, this.settings.reach);
    this.raycaster.ray.origin.copy(eye).add(this.group.position);
    this.raycaster.ray.direction.copy(direction);
    const pieces = this.#rubble.pieces;
    const [piece] = this.raycaster.intersectObjects(pieces.map(({ mesh }) => mesh), false);
    if (piece && !(rock && rock.distance < piece.distance)) {
      const lump = pieces.find(({ mesh }) => mesh === piece.object), back = lump.quaternion.clone().invert();
      const normal = piece.face.normal.clone();
      return { lump, point: piece.point.sub(this.group.position).sub(lump.position).applyQuaternion(back), normal, way: direction.clone().applyQuaternion(back) };
    }
    if (!rock) return null;
    const { lump } = this.#rubble.open(rock.target);
    return { lump, point: rock.point.sub(rock.target.at), normal: rock.normal, way: direction.clone() };
  }

  #strike(camera, player, body, now) {
    const direction = camera.getWorldDirection(new Vector3());
    // From the eye, also where the camera stands behind the player; so far along the line of sight that it starts beside them.
    const eye = camera.getWorldPosition(new Vector3()), ahead = Math.max(0, player.clone().sub(eye).dot(direction));
    eye.addScaledVector(direction, ahead).sub(this.group.position);
    this.#aim = this.#look(eye, direction);
    this.tool.swing(this.#aim?.lump.rock.host ?? 'granite');
    // In first person the tool is held before the camera, without the hands of the body.
    if (body) this.raiseArms(620, camera, now);
    if (this.#aim && !this.#aim.lump.pickup) this.#rubble.foresee(this.#aim, this.tool.held);
  }

  /**
   * @param {object} state
   * @param {boolean} state.walking
   * @param {Vector3} state.eye of the player, in the scene
   * @param {object | null} state.body of the player where it is seen
   */
  update(seconds, { walking, eye, camera, body, now, idle = true }) {
    this.minedRocks.enter(this.world());
    if (!walking) { this.#pressed = false; this.tool.show(seconds, false, camera, body); this.#walked = 0; return; }
    this.#walked += seconds;
    if (!this.lab) { if (this.#walked > 2) this.#load(); return; }
    const origin = this.terrainView.floatingOrigin.getState(), player = { x: eye.x + origin.x, z: eye.z + origin.z };
    const away = Math.hypot(player.x - this.#frame.x, player.z - this.#frame.z);
    if (!this.#rubble || (away > this.settings.rubble.keep && !this.#rubble.pieces.some(({ position }) => Math.hypot(position.x + this.#frame.x - player.x, position.z + this.#frame.z - player.z) < this.settings.rubble.keep))) this.#open(player);
    this.group.position.set(this.#frame.x - origin.x, 0, this.#frame.z - origin.z);
    this.group.updateMatrixWorld();
    for (const rock of this.#rubble.rocks.values()) rock.restAt.copy(rock.home).add(this.group.position);
    const sky = this.sky();
    if (sky) this.#effects.lightBy(sky);
    this.#effects.listen(camera, this.group.position);
    const time = this.#effects.pass(seconds);
    if (this.#pressed && this.tool.held && this.tool.ready && !this.#aim) this.#strike(camera, eye, body, now);
    const impact = this.tool.advance(time);
    if (impact && this.#aim) {
      const { glanced } = this.#rubble.land(this.#aim, this.tool.held, impact);
      if (glanced) this.#tooWeak(glanced);
    }
    if (impact) this.#aim = null;
    const chest = eye.clone().sub(this.group.position);
    chest.y -= CHEST;
    this.#rubble.update(time, chest);
    this.#seams.update(seconds, player, idle);
    this.goods.update(seconds);
    this.tool.show(seconds, true, camera, body);
    this.#effects.advance(time, seconds, camera);
  }

  #tooWeak(material) {
    const now = performance.now();
    if (now < (this.hintAfter ?? 0)) return;
    this.hintAfter = now + 4000;
    const { tools, materials } = this.lab.MATERIAL_CONFIG;
    this.notify({ kind: 'system', title: `${tools[this.tool.held].label} is too weak for ${materials[material].label.toLowerCase()}` });
  }

  dispose() {
    this.listeners.abort();
    this.#close();
    this.looks?.dispose();
    this.builder?.dispose();
    this.tool.dispose();
    this.targets.dispose();
    this.group.removeFromParent();
  }
}
