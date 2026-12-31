import { Group, Object3D } from 'three/webgpu';
import settings from '../../../config/held-light.yaml?compiled';
import { torchBody } from './TorchBody.js';
import { torchFlame } from './TorchFlame.js';
import { weaponSetKey } from './inventoryConstants.js';

export class HeldLight {
  constructor(store, scene, field) {
    this.field = field;
    this.root = new Group();
    this.root.name = 'player-offhand-light';
    this.root.visible = false;
    this.tip = new Object3D();
    const { shaft, flame } = settings;
    torchBody(this.root);
    this.wick = new Object3D();
    this.wick.position.y = shaft * 0.75 + flame * 0.5;
    this.root.add(this.wick);
    this.tip.position.y = flame * 0.5;
    this.wick.add(this.tip, torchFlame());
    scene.add(this.root);
    const sync = () => {
      const { activeWeaponSet, equipment } = store.getState();
      const item = equipment.weaponSets[weaponSetKey(activeWeaponSet)].offHand;
      this.equipped = Boolean(item && store.catalog.require(item.itemKey).tags.includes(settings.tag));
    };
    sync();
    this.unsubscribe = store.subscribe(sync);
  }

  update(walking, camera, body) {
    const visible = walking && this.equipped;
    this.root.visible = visible;
    if (this.field) this.field.held = visible ? this.tip : null;
    if (!visible) return;
    if (body?.visible) {
      body.handPosition(0, this.root.position);
      this.root.quaternion.identity();
    } else {
      camera.updateWorldMatrix(true, false);
      this.root.position.fromArray(settings.grip).applyMatrix4(camera.matrixWorld);
      camera.getWorldQuaternion(this.root.quaternion);
    }
    this.wick.quaternion.copy(this.root.quaternion).invert();
  }

  dispose() {
    this.unsubscribe();
    if (this.field) this.field.held = null;
    this.root.removeFromParent();
    this.root.traverse(node => {
      node.geometry?.dispose();
      node.material?.dispose();
    });
  }
}
