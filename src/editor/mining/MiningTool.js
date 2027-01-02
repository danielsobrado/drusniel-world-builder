import { Euler, Group, Quaternion, Vector3 } from 'three/webgpu';
import { weaponSetKey } from '../inventory/inventoryConstants.js';
import { toolOf } from './rockMaterial.js';

const way = new Vector3();
const turn = new Quaternion();
const lean = new Euler();
/** How fast the tool comes up into the hand, per second. */
const RAISE = 7;

/** The pickaxe or hammer in the player's right hand, and its swing. */
export class MiningTool {
  /** The lab's name of it, or null while the hand holds something else. */
  held = null;
  #models = new Map();
  #swing = null;
  #raised = 0;

  constructor({ store, scene, settings }) {
    Object.assign(this, { store, settings, lab: null });
    this.root = new Group();
    this.root.name = 'player-mining-tool';
    this.root.visible = false;
    scene.add(this.root);
    const sync = () => {
      const { activeWeaponSet, equipment } = store.getState();
      const item = equipment.weaponSets[weaponSetKey(activeWeaponSet)].mainHand;
      this.held = item ? toolOf(store.catalog.require(item.itemKey), settings) : null;
      this.#swing = null;
    };
    sync();
    this.unsubscribe = store.subscribe(sync);
  }

  /** @param {object} lab @returns {Group[]} the models, for their pipelines to be made */
  load(lab) {
    this.lab = lab;
    return Object.values(this.settings.tools).map((tool) => {
      const holder = new Group(), model = lab.createToolModel(tool);
      // Modelled with the working end at zero; in the hand it turns about the grip.
      model.position.set(0, lab.MINING_CONFIG.swing.handle - 0.05, -0.2);
      holder.add(model);
      holder.visible = false;
      this.#models.set(tool, holder);
      this.root.add(holder);
      return holder;
    });
  }

  get ready() { return this.#swing === null || this.#swing.ready; }

  swing(material) {
    this.#swing = new this.lab.ToolSwing(this.held, material);
    this.#swing.begin();
  }

  /** @returns {object | null} the impact, in the moment the head lands */
  advance(seconds) { return this.#swing?.advance(seconds) ?? null; }

  /** @param {{ visible: boolean, handPosition: Function } | null} body of the player where it is seen */
  show(seconds, shown, camera, body) {
    const visible = shown && this.held !== null && this.#models.size > 0;
    this.root.visible = visible;
    this.#raised = visible ? Math.min(1, this.#raised + seconds * RAISE) : 0;
    if (!visible) return;
    for (const [tool, model] of this.#models) model.visible = tool === this.held;
    const model = this.#models.get(this.held), { rest } = this.lab.MINING_CONFIG.swing, { drawn } = this.lab.MINING_CONFIG.tools[this.held];
    const angle = this.#swing?.angle ?? rest;
    // At zero the head is in the rock; drawn back it is over the shoulder.
    const driven = this.#swing ? Math.min(1, Math.max(0, 1 - angle / drawn)) : 0;
    camera.updateWorldMatrix(true, false);
    camera.getWorldQuaternion(turn);
    camera.getWorldDirection(way);
    if (body?.visible) {
      body.handPosition(1, this.root.position);
      lean.setFromQuaternion(turn, 'YXZ');
      this.root.quaternion.setFromEuler(lean.set(lean.x * 0.4, lean.y, 0, 'YXZ'));
    } else {
      this.root.position.fromArray(this.settings.grip);
      this.root.position.y -= (1 - this.#raised) * 0.6;
      this.root.position.applyMatrix4(camera.matrixWorld).addScaledVector(way, (this.#swing?.ready === false ? driven : 0) * this.settings.lunge);
      this.root.quaternion.copy(turn);
    }
    model.rotation.set(angle - this.settings.lean - driven * 0.35, 0, this.settings.tilt * (1 - driven) + (this.#swing?.ringing ?? 0));
  }

  dispose() {
    this.unsubscribe();
    this.root.removeFromParent();
    this.root.traverse(({ geometry, material }) => { geometry?.dispose(); material?.dispose(); });
  }
}
