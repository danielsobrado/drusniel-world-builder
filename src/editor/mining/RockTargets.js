import { Color, DoubleSide, Matrix4, Mesh, MeshBasicMaterial, Object3D, Raycaster, Vector3 } from 'three/webgpu';
import { placeAlpineRock } from '../stylized/alpine/AlpineRockView.js';
import { ALPINE_CELL_METERS } from '../stylized/alpine/alpineRockField.js';
import { geologicalRockFamilyForTile } from '../stylized/rockGeologicalFamilies.js';
import { looseRockSnow, rockMaterial } from './rockMaterial.js';

const CANONICAL = Object.freeze({ x: 0, z: 0 });
const WHITE = new Color(1, 1, 1);
const scratch = new Object3D();
const place = new Vector3();
const row = new Matrix4();

/**
 * @typedef {object} RockTarget a rock of the world that can be mined
 * @property {string} id of its placement
 * @property {string} chunk `x:z`, by which it is redrawn
 * @property {import('three').BufferGeometry} geometry
 * @property {Matrix4} matrix in canonical metres
 * @property {Vector3} at where it stands, on the ground
 * @property {number} breadth
 * @property {{ host: string, ore: string | null }} material
 * @property {Color} tint of its colours
 * @property {number | null} snow how snowy its layered stone is, or null for rock in colours of its own
 * @property {() => void} hide takes it out of what is drawn, in this frame
 */

/** The rocks of the land, from the two views that place them: crags, and boulders and stones. */
export class RockTargets {
  constructor({ surface, terrainView, minedRocks, settings }) {
    Object.assign(this, { surface, terrainView, minedRocks, settings });
    this.raycaster = new Raycaster();
    this.probe = new Mesh(undefined, new MeshBasicMaterial({ side: DoubleSide }));
    this.probe.matrixAutoUpdate = false;
  }

  chunkOf(x, z) {
    const size = this.terrainView.chunkWorldSize;
    return [Math.floor(x / size), Math.floor(-z / size)];
  }

  familyAt(x, z) {
    const { tileSize } = this.terrainView.worldStore;
    const tile = this.terrainView.worldStore.getTile(Math.floor(x / tileSize), Math.floor(-z / tileSize));
    return geologicalRockFamilyForTile(tile).id;
  }

  /** @returns {RockTarget[]} rocks whose middle lies within `reach` metres, nearest first */
  near(x, z, reach) {
    const found = [...this.crags(x, z, reach), ...this.boulders(x, z, reach)];
    const far = ({ at }) => Math.hypot(at.x - x, at.z - z);
    return found.sort((one, other) => far(one) - far(other));
  }

  fits(breadth) { return breadth >= this.settings.size.least && breadth <= this.settings.size.most; }

  *crags(x, z, reach) {
    const view = this.surface.alpineRockView;
    if (!view?.meshes.length) return;
    const cell = (value) => Math.floor(value / ALPINE_CELL_METERS);
    // A cluster or its scree can lie a cell outside its own.
    for (let cellX = cell(x - reach) - 1; cellX <= cell(x + reach) + 1; cellX += 1) {
      for (let cellZ = cell(z - reach) - 1; cellZ <= cell(z + reach) + 1; cellZ += 1) {
        for (const rock of view.residency.cells.get(`${cellX}:${cellZ}`) ?? []) {
          const breadth = rock.scale * Math.max(1, rock.stretch);
          if (Math.hypot(rock.x - x, rock.z - z) > reach || !this.fits(breadth) || this.minedRocks.has(rock.id) || !view.meshes[rock.kind]) continue;
          placeAlpineRock(scratch, rock, CANONICAL);
          const at = new Vector3(rock.x, rock.y, rock.z);
          yield {
            id: rock.id, chunk: this.chunkOf(rock.x, rock.z).join(':'), geometry: view.meshes[rock.kind].geometry, matrix: scratch.matrix.clone(),
            at, breadth, material: rockMaterial(rock.id, this.familyAt(rock.x, rock.z), this.settings), tint: WHITE, snow: rock.snow ?? 0,
            hide: () => this.hide(view.root, scratch, rock),
          };
        }
      }
    }
  }

  *boulders(x, z, reach) {
    const view = this.surface.rockView;
    if (!view) return;
    const [firstX, lastZ] = this.chunkOf(x - reach, z - reach), [lastX, firstZ] = this.chunkOf(x + reach, z + reach);
    for (let chunkX = firstX; chunkX <= lastX; chunkX += 1) {
      for (let chunkZ = firstZ; chunkZ <= lastZ; chunkZ += 1) {
        for (const placement of view.manifestStore.get(chunkX, chunkZ) ?? []) {
          const prototype = view.prototypes[placement.prototypeIndex];
          const breadth = (view.prototypeFootprints[placement.prototypeIndex] ?? 0) * placement.scale;
          if (!prototype || Math.hypot(placement.x - x, placement.z - z) > reach || !this.fits(breadth) || this.minedRocks.has(placement.stableId)) continue;
          const matrix = view.placementMatrix(placement), family = this.familyAt(placement.x, placement.z);
          yield {
            id: placement.stableId, chunk: `${chunkX}:${chunkZ}`, geometry: prototype.geometry, matrix,
            at: new Vector3(placement.x, placement.height, placement.z), breadth,
            material: rockMaterial(placement.stableId, family, this.settings), tint: prototype.material.color ?? WHITE, snow: looseRockSnow(family),
            hide: () => this.hideAt(view.root, matrix),
          };
        }
      }
    }
  }

  hide(root, target, rock) {
    placeAlpineRock(target, rock, CANONICAL);
    this.hideAt(root, target.matrix);
  }

  /** The views write their instances again some frames later; until then the one that stands here shrinks to nothing. */
  hideAt(root, matrix) {
    const origin = this.terrainView.floatingOrigin.getState();
    place.setFromMatrixPosition(matrix);
    root.updateWorldMatrix(true, true);
    const goal = { x: place.x - origin.x, y: place.y, z: place.z - origin.z };
    root.traverse((mesh) => {
      if (!mesh.isInstancedMesh) return;
      for (let index = 0; index < mesh.count; index += 1) {
        mesh.getMatrixAt(index, row);
        place.setFromMatrixPosition(row).applyMatrix4(mesh.matrixWorld);
        if (Math.abs(place.x - goal.x) + Math.abs(place.y - goal.y) + Math.abs(place.z - goal.z) > 0.02) continue;
        const { elements } = row;
        for (const axis of [0, 1, 2, 4, 5, 6, 8, 9, 10]) elements[axis] = 0;
        mesh.setMatrixAt(index, row);
        mesh.instanceMatrix.needsUpdate = true;
      }
    });
  }

  /**
   * What a ray meets first among these rocks. `origin` and `direction` are canonical.
   * @returns {{ target: RockTarget, point: Vector3, normal: Vector3, distance: number } | null} canonical too
   */
  cast(targets, origin, direction, reach) {
    let best = null;
    this.raycaster.far = reach;
    for (const target of targets) {
      // From the eye, as single precision is too coarse for canonical metres.
      this.probe.geometry = target.geometry;
      this.probe.matrixWorld.copy(target.matrix);
      for (const [at, axis] of ['x', 'y', 'z'].entries()) this.probe.matrixWorld.elements[12 + at] -= origin[axis];
      this.raycaster.ray.origin.set(0, 0, 0);
      this.raycaster.ray.direction.copy(direction);
      const [hit] = this.raycaster.intersectObject(this.probe, false);
      if (!hit?.face || (best && hit.distance >= best.distance)) continue;
      const normal = hit.face.normal.clone().transformDirection(this.probe.matrixWorld);
      if (normal.dot(direction) > 0) normal.negate();
      best = { target, point: hit.point.clone().add(origin), normal, distance: hit.distance };
    }
    return best;
  }

  dispose() { this.probe.material.dispose(); }
}
