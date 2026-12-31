import { CylinderGeometry, Group, Mesh, MeshBasicMaterial, Object3D } from 'three/webgpu';
import settings from '../../../config/held-light.yaml?compiled';
import { weaponSetKey } from './inventoryConstants.js';

function part(parent, top, bottom, length, colour, y) {
  const mesh = new Mesh(new CylinderGeometry(top, bottom, length, 8), new MeshBasicMaterial({ color: colour }));
  mesh.position.y = y;
  parent.add(mesh);
  return mesh;
}

export class HeldLight {
  constructor(store, scene, field) {
    this.field = field;
    this.root = new Group();
    this.root.name = 'player-offhand-light';
    this.root.visible = false;
    this.tip = new Object3D();
    const { radius, shaft, flame, wood, wrap, fire } = settings;
    part(this.root, radius, radius * 0.75, shaft, wood, shaft / 4);
    part(this.root, radius * 2, radius, flame, wrap, shaft * 0.75);
    this.tip.position.y = shaft * 0.75 + flame;
    this.root.add(this.tip);
    this.flame = part(this.tip, 0, radius * 2, flame, fire, 0);
    scene.add(this.root);
    const sync = () => {
      const { activeWeaponSet, equipment } = store.getState();
      const item = equipment.weaponSets[weaponSetKey(activeWeaponSet)].offHand;
      this.equipped = Boolean(item && store.catalog.require(item.itemKey).tags.includes(settings.tag));
    };
    sync();
    this.unsubscribe = store.subscribe(sync);
  }

  update(walking, camera, body, now) {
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
    this.flame.scale.y = 1 + settings.pulse * Math.sin(now * settings.frequency);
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
