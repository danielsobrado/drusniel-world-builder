import { Mesh, Vector3 } from 'three/webgpu';
import { cameraViewMatrix, normalize, transformNormalToView, uniform, vec4 } from 'three/tsl';
import { rockShadeEmission } from '../stylized/forest/foliageLight.js';
import { cragStone } from '../stylized/alpine/AlpineRockMaterial.js';

/** Share of the shade light of the land's rocks that pieces take. */
const SHADE_LIGHT = 0.5;

/** The layered stone that a rock had where it stood, carried along by its pieces as they turn. */
function layeredSkin({ point, local }) {
  const place = uniform(new Vector3()).onObjectUpdate(({ object }) => object.userData.rock.restAt);
  const snow = uniform(0).onObjectUpdate(({ object }) => object.userData.rock.target.snow);
  const stone = cragStone({ point: point.add(place), normal: local, baseNormal: normalize(cameraViewMatrix.mul(vec4(local, 0)).xyz), snow });
  // Worked out as it stood; back into the space of the piece, and on with it.
  const own = vec4(stone.normal, 0).mul(cameraViewMatrix).xyz;
  return { color: stone.color, roughness: stone.roughness, normal: normalize(transformNormalToView(own)) };
}

/** One material for each kind of rock: the veins and cracks laid over a rock that stands, and the stone of its pieces. */
export class MinedLooks {
  /** @param {(mesh: Mesh) => void} register has the pipelines of a mesh made ahead of its first frame */
  constructor(lab, register) {
    Object.assign(this, { lab, register });
    this.made = new Map();
    this.probes = new Map();
  }

  #make(key, options, finish = () => {}) {
    let material = this.made.get(key);
    if (!material) {
      this.made.set(key, material = this.lab.createMinedNodeMaterial(options));
      finish(material);
    }
    return material;
  }

  overlay(kind) { return this.#make(`over:${kind}`, { material: kind, overlay: true }); }

  stone(kind, layered) {
    return this.#make(`${layered ? 'layered' : 'loose'}:${kind}`, { material: kind, ...(layered ? { skin: layeredSkin } : {}) }, (stone) => {
      // The light that the rocks of the land have in their shade; all of it would make broken faces glow.
      stone.emissiveNode = stone.emissiveNode.add(rockShadeEmission(stone.colorNode).mul(SHADE_LIGHT));
    });
  }

  /** Has the stone of a rock's pieces compiled while the rock still stands: a mesh of it that is too small to see. */
  prepare(rock, group) {
    const material = this.stone(rock.kind, rock.layered);
    if (this.probes.has(material)) return;
    const probe = new Mesh(rock.lump.mesh.geometry.clone(), material);
    probe.scale.setScalar(1e-5);
    probe.castShadow = probe.receiveShadow = true;
    probe.frustumCulled = false;
    probe.userData.rock = rock;
    probe.userData.mined = new this.lab.MinedState(rock.vein);
    this.probes.set(material, probe);
    group.add(probe);
    this.register(probe);
  }

  dispose() {
    for (const probe of this.probes.values()) { probe.removeFromParent(); probe.geometry.dispose(); }
    this.probes.clear();
    for (const material of this.made.values()) material.dispose();
    this.made.clear();
  }
}
