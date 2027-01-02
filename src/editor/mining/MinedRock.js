import { Matrix4, Mesh, Quaternion, Vector3 } from 'three/webgpu';
import { rockMesh } from './rockSolid.js';
import { shareOf } from './rockMaterial.js';

/** A solid that can be struck: a rock that still stands, or a piece of one. Places are in the space of mining. */
export class Lump {
  feed = null;
  /** The cracked mesh of the solid, the same without the pieces that dropped off, and those pieces. */
  field = null;
  holed = null;
  gone = [];
  /** How far the cracks are to run. */
  reach = 0;
  /** The blow that breaks it, while its pieces are still worked out. */
  waiting = null;
  held = false;
  loose = false;
  age = 0;

  constructor({ key, rock, solid, state, mesh, origin = new Vector3(), position, volume, shard = null }) {
    Object.assign(this, { key, rock, solid, state, mesh, origin, position, volume, shard });
    this.quaternion = new Quaternion();
    this.pickup = shard?.pickup ?? false;
    mesh.matrixAutoUpdate = false;
    this.#mark(mesh);
    this.pose();
  }

  #mark(mesh) { Object.assign(mesh.userData, { rock: this.rock, mined: this.state }); }

  /** Crystals and lumps of ore that stand on it, in place of those before; they go where it goes. */
  wear(geometry, material) {
    this.clusters?.removeFromParent();
    this.clusters?.geometry.dispose();
    this.clusters = geometry ? new Mesh(geometry, material) : null;
    if (!geometry) return;
    this.#mark(this.clusters);
    this.clusters.castShadow = this.clusters.receiveShadow = true;
    this.mesh.add(this.clusters);
  }

  pose(scale = 1) {
    this.mesh.matrix.makeRotationFromQuaternion(this.quaternion).scale(new Vector3(scale, scale, scale)).setPosition(this.position)
      .multiply(new Matrix4().makeTranslation(-this.origin.x, -this.origin.y, -this.origin.z));
    this.mesh.matrixWorldNeedsUpdate = true;
  }

  toWorld(point) { return point.clone().applyQuaternion(this.quaternion).add(this.position); }

  drop() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.wear(null);
    this.feed?.dispose();
    this.feed = null;
  }
}

/** A rock of the world as mining knows it: what it is made of, its ore, and the damage it has taken. */
export class MinedRock {
  /** Whether mining draws it, rather than the view that placed it. */
  borrowed = false;

  /** @param {import('./RockTargets.js').RockTarget} target @param {{ x: number, z: number }} frame zero of the space of mining */
  constructor(lab, looks, target, frame) {
    const { host, ore } = target.material;
    this.target = target;
    this.id = target.id;
    this.host = host;
    this.ore = ore;
    this.kind = ore ?? host;
    this.home = new Vector3(target.at.x - frame.x, target.at.y, target.at.z - frame.z);
    this.restAt = this.home.clone();
    this.layered = target.snow !== null;
    this.settings = lab.normalizeMaterial(this.kind);
    const solid = lab.solidFromMesh(rockMesh(target), { material: this.kind, seed: Math.floor(shareOf(target.id) * 2 ** 31) });
    this.vein = ore ? lab.veinOrigin(this.settings, solid.seed, [solid.mesh]) : [0, 0, 0];
    this.lump = new Lump({
      key: target.id, rock: this, solid, state: new lab.MinedState(this.vein), position: this.home.clone(), volume: lab.meshVolume(solid.mesh),
      mesh: new Mesh(lab.createMinedGeometry(solid), looks.overlay(this.kind)),
    });
    this.damage = lab.NO_DAMAGE;
    // Laid over the rock of the world, which casts the shadow.
    this.lump.mesh.receiveShadow = true;
    const clusters = ore && lab.growOutcrops(solid.mesh, 1, this.settings, this.vein);
    if (clusters) this.lump.wear(lab.createMinedGeometry({ mesh: clusters }, { ore: true }), looks.stone(this.kind, this.layered));
  }

  /** What a piece of it is worth, by material. */
  worth(lab, piece) {
    if (!this.ore) return lab.yieldOf(piece);
    const { volume, ore } = lab.oreVolume(lab.meshInPlace(piece), this.settings, this.vein);
    const share = volume > 0 ? Math.min(1, ore / volume) : 0, { materials } = lab.MATERIAL_CONFIG;
    return { [this.host]: lab.yieldOf({ mesh: piece.mesh, material: this.host })[this.host] * (1 - share), [this.ore]: piece.volume * share * materials[this.ore].yield };
  }
}
