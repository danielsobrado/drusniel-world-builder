import { BufferGeometry, Object3D } from 'three';
import { ALPINE_CELL_METERS } from '../../stylized/alpine/alpineRockField.js';
import { createAlpineRockGeometry } from '../../stylized/alpine/alpineRockGeometry.js';
import { placeAlpineRock } from '../../stylized/alpine/AlpineRockView.js';
import { CELL_PENDING } from '../../stylized/lod/CellResidency.js';
import { COLLISION_BUILD_DEFERRED } from '../CollisionBuildResult.js';
import { createCollisionSourceId } from '../CollisionIds.js';
import { COLLISION_LAYERS } from '../CollisionLayers.js';
import { createMeshInstanceCollider } from '../colliders/ColliderRecords.js';
import { createMeshColliderPrototype } from '../mesh/MeshColliderPrototype.js';
import { createMeshInstanceTransform, transformPrototypeBounds } from '../mesh/MeshInstanceTransform.js';
import { minedRocks } from '../../mining/MinedRocks.js';

/** Mesh instances scale evenly, so a rock's height is part of its shape, in steps of this share of its width. */
const STRETCH_STEP = 0.05;
/** The drawn shape itself: a coarser one would let the eye through the face of a large crag. */
const MAXIMUM_TRIANGLES = 2420;
const CANONICAL = Object.freeze({ x: 0, z: 0 });

/** Makes the crags and boulders of `AlpineRockView` solid, in the shape and at the place they are drawn. */
export class CragCollisionProvider {
  constructor({ view, chunkWorldSize, config }) {
    Object.assign(this, { view, chunkWorldSize, config, world: null });
    this.descriptor = Object.freeze({ id: 'production-crag-collision' });
    this.prototypes = new Map();
    this.sculpted = new Map();
    this.target = new Object3D();
    this.dirty = new Set();
    this.releaseMined = minedRocks.subscribe((id, chunk) => { if (id.startsWith('crag:')) this.dirty.add(chunk); });
  }

  /** Chunks where a crag was mined since they were built. */
  consumeDirtyOwnerChunks(activeKeys) {
    const keys = activeKeys.filter((key) => this.dirty.delete(key));
    this.dirty.clear();
    return keys;
  }

  attachWorld(world) { this.world = world; }

  getProfileCount() { return this.prototypes.size; }

  makePrototype(id, kind, stretch) {
    let sculpted = this.view.meshes?.[kind]?.geometry ?? this.sculpted.get(kind);
    if (!sculpted) this.sculpted.set(kind, sculpted = createAlpineRockGeometry(kind));
    const geometry = new BufferGeometry().setIndex(sculpted.index).setAttribute('position', sculpted.attributes.position.clone()).scale(1, stretch, 1);
    this.prototypes.set(id, this.world.registerPrototype(createMeshColliderPrototype({
      id, geometry, maximumTriangles: MAXIMUM_TRIANGLES, maxLeafTriangles: this.config.bvhMaxLeafTriangles, metadata: { source: 'crag', closed: true },
    })));
    geometry.dispose();
  }

  colliderFor(rock, prototype, stableId, ownerChunkX, ownerChunkZ) {
    placeAlpineRock(this.target, rock, CANONICAL);
    this.target.scale.setScalar(rock.scale);
    this.target.updateMatrix();
    const transform = Object.freeze(this.target.matrix.toArray());
    return createMeshInstanceCollider({
      sourceId: createCollisionSourceId('crag', stableId),
      layers: COLLISION_LAYERS.solid,
      ownerChunkX,
      ownerChunkZ,
      aabb: transformPrototypeBounds(prototype.bounds, createMeshInstanceTransform(transform).matrix),
      prototypeId: prototype.id,
      transform,
    });
  }

  buildChunkData(chunkX, chunkZ) {
    const size = this.chunkWorldSize, colliders = [];
    let made = false, missing = false;
    // A cell's cluster or scree can lie up to a cell outside it.
    const cellsOf = (chunk) => [Math.floor(chunk * size / ALPINE_CELL_METERS) - 1, Math.ceil((chunk + 1) * size / ALPINE_CELL_METERS)];
    const [firstX, lastX] = cellsOf(chunkX), [firstZ, lastZ] = cellsOf(-chunkZ - 1);
    for (let cellX = firstX; cellX <= lastX; cellX += 1) {
      for (let cellZ = firstZ; cellZ <= lastZ; cellZ += 1) {
        const rocks = this.view.rocksInCell(cellX, cellZ);
        if (rocks === CELL_PENDING) return COLLISION_BUILD_DEFERRED;
        rocks?.forEach((rock, index) => {
          if (minedRocks.has(rock.id)) return;
          if (Math.floor(rock.x / size) !== chunkX || Math.floor(-rock.z / size) !== chunkZ) return;
          if (rock.scale < this.config.minimumCollidableWidth || rock.scale * rock.stretch < this.config.minimumCollidableHeight) return;
          const step = Math.max(1, Math.round(rock.stretch / STRETCH_STEP)), id = `crag:${rock.kind}:${step}`;
          if (!this.prototypes.has(id)) {
            // One new shape a frame: the chunk is asked for again, and has it then.
            missing ||= made;
            if (made) return;
            this.makePrototype(id, rock.kind, step * STRETCH_STEP);
            made = true;
          }
          colliders.push(this.colliderFor(rock, this.prototypes.get(id), `${cellX}:${cellZ}:${index}`, chunkX, chunkZ));
        });
        if (missing) return COLLISION_BUILD_DEFERRED;
      }
    }
    const signature = colliders.map(({ sourceId, prototypeId, transform }) => [sourceId, prototypeId, ...transform].join(',')).join(';');
    return Object.freeze({ signature, colliders, stats: Object.freeze({ blocking: colliders.length, colliders: colliders.length }) });
  }

  dispose() {
    this.releaseMined();
    for (const prototype of this.prototypes.values()) prototype.resource?.dispose?.();
    this.prototypes.clear();
    for (const geometry of this.sculpted.values()) geometry.dispose();
    this.sculpted.clear();
    this.world = null;
  }
}
