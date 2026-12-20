import * as THREE from 'three/webgpu';
import { attribute } from 'three/tsl';
import { settlementPavingJob } from '../paving/SettlementPavingGeometry.js';
import { SHADE_LAYER } from '../paving/SettlementPavingGeometry.js';
import { createPavingMaterial, createShadeMaterial } from '../paving/SettlementPavingMaterial.js';
import { dressingFor, SETTLEMENT_SURFACE_SETS, TIMBER_TONES } from '../surfaces/SettlementDressing.js';
import { loadInteriorProps } from './interior/RoomProps.js';
import { isGrownKind } from '../grown/GrownKinds.js';
import { createInteriorMeshes } from './interior/InteriorMeshes.js';
import { createSettlementTerrainHeightSampler, settlementFoundationJob } from './SettlementFoundationGeometry.js';
import { gradeTownMaterial } from '../../../../render/materials/townGrade.js';
import { settlementDoorwayJob, settlementInteriorJob } from './SettlementInteriorGeometry.js';
import { settlementPlacementsJob } from './SettlementPlacements.js';
import { prepareSurfaceJob } from './SettlementPreparationJobs.js';
import { createSettlementHaze, createSettlementSmoke } from './SettlementSmoke.js';
import { stagedDrawPublication, WAIT_FOR_DRAW_PREPARATION } from '../../../../render/preparation/StagedDrawPublication.js';

const UP = new THREE.Vector3(0, 1, 0);
/** Share of a loose stone's size sunk into the ground, so it sits in the soil rather than on it. */
const STONE_SINK = 0.06;

/**
 * The ground snow of the biomes a town stands in, averaged over its centre and
 * a ring round it, so a town on a biome border takes the share it is in.
 */
function townSnow(generator, settlement, snowGroundByTile) {
  if (!snowGroundByTile.length || typeof generator?.sampleTile !== 'function') return 0;
  let sum = 0;
  let count = 0;
  for (const [dx, dz] of [[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12]]) {
    const tile = generator.sampleTile(settlement.cellX + dx, settlement.cellZ + dz);
    if (!Number.isInteger(tile) || tile === 0) continue;
    sum += snowGroundByTile[tile] ?? 0;
    count += 1;
  }
  return count ? sum / count : 0;
}

/**
 * Ground height at a plan-space point, as the terrain mesh draws it: the
 * generator's height at the four surrounding vertices, bilinearly blended.
 * Sampling the height function itself between vertices would follow a surface
 * the mesh does not have, and paving would dip under it on every slope.
 */
function terrainHeightSampler(generator, settlement, tileSize) {
  return createSettlementTerrainHeightSampler((x, z) => generator.sampleHeight(x, z), settlement, tileSize);
}

function pavingMesh(arrays, material) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(arrays.positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(arrays.uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(arrays.colors, 3));
  geometry.setAttribute('pavingEdge', new THREE.BufferAttribute(arrays.edges, 1));
  geometry.setIndex(new THREE.BufferAttribute(arrays.indices, 1));
  geometry.setAttribute('normal', new THREE.BufferAttribute(arrays.normals, 3));
  geometry.boundingSphere = arrays.boundingSphere;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `settlement-paving-${arrays.kind}`;
  // Not for the streamed draw-preparation queue: it hides what it has not reached.
  mesh.userData.skipWarmup = true;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/** Which role of a dressing each paving layer is laid in. */
const LAYER_ROLE = Object.freeze({ earth: 'earth', cobble: 'cobble', flagstone: 'flagstone' });

/** Preparation is waiting on the prop pack: give the frame back rather than spin. */
const WAIT_FOR_PROPS = Symbol('wait for interior props');

/**
 * One settlement as the view holds it: its dressing, its placements and its
 * paving. The dressing's textures load in parallel from the moment the site is
 * adopted; placements and paving geometry are prepared in slices by `advance`,
 * because each needs terrain height samples.
 */
export class SettlementSite {
  constructor({ entry, plan, generator, tileSize, library, review = null, construction = null, residency = null, cellStreamer = null, getDrawPreparation = () => null, snowGroundByTile = [] }) {
    this.getDrawPreparation = getDrawPreparation;
    this.id = entry.settlement.id;
    this.settlement = entry.settlement;
    this.plan = plan;
    this.review = review;
    this.residency = residency;
    this.roomIndex = residency?.index(this, generator, tileSize);
    this.cellStreamer = cellStreamer;
    cellStreamer?.attach(this);
    const preference = plan.profile.hasRegionalIdentity ? plan.profile.recipe?.architecture?.dressingPreference : null;
    this.dressing = dressingFor(entry.settlement, plan.profile.style, preference, { grown: plan.buildings.some(({ kind }) => isGrownKind(kind)) });
    const { timberTone, timber, plaster, stone, rubble, roof } = this.dressing;
    this.buildingDressingKey = [timberTone, timber, plaster, stone, rubble, roof].join('|');
    this.poolPrefix = `${this.buildingDressingKey}|${plan.profile.style.key}|`;
    this.surfaces = null;
    this.dressed = false;
    this.disposed = false;
    const { surfaces: loading, release } = library.acquire(this.dressing);
    this.releaseSurfaces = release;
    loading.then((surfaces) => {
      if (!this.disposed) this.surfaces = Object.freeze({ ...surfaces, timberTint: TIMBER_TONES[this.dressing.timberTone] });
    }, (error) => {
      if (this.disposed) return;
      this.surfaceError = error;
      console.warn(`Settlement ${this.id} could not load its surface textures.`, error);
    });
    // Rooms are furnished from the scanned prop pack, fetched as the first town comes near.
    this.props = undefined;
    loadInteriorProps(library.base).then((props) => { this.props = props; });
    this.centre = { x: entry.settlement.cellX * tileSize, z: -entry.settlement.cellZ * tileSize };
    /** Per-instance look of this town's buildings: neutral tint, w = the snow lying on them (SettlementSnow). */
    this.biomeLook = Object.freeze([1, 1, 1, townSnow(generator, entry.settlement, snowGroundByTile)]);
    this.placements = null;
    this.smithies = [];
    this.paving = new THREE.Group();
    this.paving.name = `settlement-paving-${this.id}`;
    this.pavingReady = false;
    this.surfaceResidencyMeshes = [];
    this.job = this.prepare(generator, tileSize, construction);
  }

  *prepare(generator, tileSize, construction) {
    const heightAt = terrainHeightSampler(generator, this.settlement, tileSize);
    const placements = yield* settlementPlacementsJob(this.settlement, this.plan, tileSize, heightAt);
    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const keyCounts = new Map();
    for (const [index, placement] of placements.entries()) {
      const sunk = placement.scale === 1 ? 0 : placement.scale * STONE_SINK;
      position.set(placement.x, placement.y - sunk, placement.z);
      rotation.setFromAxisAngle(UP, placement.rotationY);
      const matrix = new THREE.Matrix4().compose(position, rotation, scale.setScalar(placement.scale));
      // No two houses weathered alike: a stable shade per placement, over the pooled mesh.
      const colorVariation = placement.small ? 1 : 0.86 + placement.seed * 0.22;
      placement.near = { matrix, fade: 0, seed: placement.seed, ditherDirection: 1, colorVariation };
      placement.far = { matrix, fade: 0, seed: placement.seed, ditherDirection: -1, colorVariation };
      placement.shown = 0;
      placement.key = `${this.buildingDressingKey}|${placement.key}`;
      keyCounts.set(placement.key, (keyCounts.get(placement.key) ?? 0) + 1);
      if (index % 16 === 15) yield;
    }
    if (this.review) placements[this.review.index].standalone = true;
    this.keyCounts = keyCounts;
    this.placements = placements;
    this.smithies = placements.filter(placement => placement.kind === 'smithy');
    // Smoke needs only the plan; it rides with the paving, which shares its frame.
    const smoke = createSettlementSmoke(this.plan);
    if (smoke) this.paving.add(smoke);
    const haze = createSettlementHaze(this.plan, heightAt);
    if (haze) this.paving.add(haze);
    // Rooms wear the town's own timber, plaster and stone: built once those are in.
    while (this.props === undefined) yield WAIT_FOR_PROPS;
    const rooms = this.review
      ? { buildings: this.plan.buildings.filter((_, index) => index !== this.review.index) }
      : this.plan;
    const buildRoom = construction?.({ generator, tileSize, settlement: this.settlement, plan: this.plan });
    this.interiorArrays = this.cellStreamer
      ? yield* settlementDoorwayJob(rooms, this.props)
      : yield* settlementInteriorJob(rooms, this.props, buildRoom, this.roomIndex);
    yield;
    this.foundationArrays = yield* settlementFoundationJob(this.plan, heightAt);
    yield;
    const tileMetres = Object.fromEntries(Object.entries(LAYER_ROLE)
      .map(([layer, role]) => [layer, SETTLEMENT_SURFACE_SETS[this.dressing[role]].tileMetres]));
    this.pavingArrays = yield* settlementPavingJob(this.plan, heightAt, tileMetres);
    for (const arrays of this.pavingArrays) yield* prepareSurfaceJob(arrays, true);
    for (const arrays of this.interiorArrays ?? []) yield* prepareSurfaceJob(arrays);
    if (this.foundationArrays) yield* prepareSurfaceJob(this.foundationArrays, true);
  }

  /** Runs preparation until `shouldYield`. Returns true once paving geometry exists. */
  advance(shouldYield) {
    if (!this.job) return true;
    for (;;) {
      const step = this.job.next();
      if (step.done) {
        this.job = null;
        return true;
      }
      if (step.value === WAIT_FOR_PROPS || shouldYield()) return false;
    }
  }

  /** Turns finished paving geometry into meshes, once the dressing's textures are in. */
  *installation() {
    this.stagedMeshes = [];
    this.interiorMaterials = new Map();
    this.interiorSurfaces = { ...this.surfaces, props: this.props?.surface ?? null, furnishings: this.props?.furnishings ?? null };
    for (const arrays of this.pavingArrays) {
      const material = arrays.kind === SHADE_LAYER
        ? createShadeMaterial()
        : createPavingMaterial(arrays.kind, this.surfaces[LAYER_ROLE[arrays.kind]], this.plan.profile.style.style);
      const mesh = pavingMesh(arrays, material);
      // Occlusion darkens what is under it; it must not take a shadow of its own.
      if (arrays.kind === SHADE_LAYER) mesh.receiveShadow = false;
      this.stagedMeshes.push(mesh);
      yield;
    }
    const firstRoom = this.stagedMeshes.length;
    for (const arrays of this.interiorArrays ?? []) {
      this.stagedMeshes.push(...createInteriorMeshes([arrays], this.interiorSurfaces, this.interiorMaterials));
      yield;
    }
    if (this.roomIndex) {
      this.roomMeshes = this.stagedMeshes.slice(firstRoom);
      for (const room of this.roomIndex.rooms) Object.assign(room, { site: this, meshes: this.roomMeshes });
    }
    if (this.foundationArrays) {
      const stoneSet = this.surfaces?.stone ?? null;
      const material = new THREE.MeshStandardNodeMaterial({
        color: '#ffffff',
        map: stoneSet?.color ?? null,
        normalMap: stoneSet?.normal ?? null,
        roughnessMap: stoneSet?.arm ?? null,
        aoMap: stoneSet?.arm ?? null,
        aoMapIntensity: 1,
        vertexColors: true,
        roughness: 1,
        metalness: 0,
      });
      material.userData.workshopSlot = 'stone';
      gradeTownMaterial(material, 'stone', { plastered: false, heightNode: attribute('footHeight', 'float') });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(this.foundationArrays.positions, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(this.foundationArrays.uvs, 2));
      geometry.setAttribute('color', new THREE.BufferAttribute(this.foundationArrays.colors, 3));
      geometry.setAttribute('footHeight', new THREE.BufferAttribute(this.foundationArrays.footHeights, 1));
      geometry.setIndex(new THREE.BufferAttribute(this.foundationArrays.indices, 1));
      geometry.setAttribute('normal', new THREE.BufferAttribute(this.foundationArrays.normals, 3));
      geometry.boundingSphere = this.foundationArrays.boundingSphere;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `settlement-foundations-${this.id}`;
      mesh.userData.skipWarmup = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.stagedMeshes.push(mesh);
      yield;
    }
    if (this.review) {
      this.stagedMeshes.push(...this.review.meshes(this.props, this.surfaces));
      yield;
    }
    yield* stagedDrawPublication(this.paving, this.stagedMeshes, this.getDrawPreparation());
    this.paving.add(...this.stagedMeshes);
    // Rooms are seen only through their openings; the street's doorways always draw.
    this.interiorMeshes = this.stagedMeshes.filter(mesh => mesh.userData.interiorKey && !mesh.userData.interiorKey.startsWith('exterior'));
    this.surfaceResidencyMeshes = this.stagedMeshes;
    this.stagedMeshes = null;
    this.interiorArrays = null;
    this.foundationArrays = null;
    this.pavingArrays = null;
    this.pavingReady = true;
  }

  /**
   * Draws a cell's room batches only within `range` metres of its bounds (hidden
   * again past `range + hysteresis`). From farther out a doorway is a few pixels,
   * and every batch was a draw on every frame of an approach.
   */
  cullInteriors(focus, range, hysteresis) {
    for (const mesh of this.interiorMeshes ?? []) {
      const sphere = mesh.geometry.boundingSphere;
      const gap = Math.hypot(sphere.center.x + this.centre.x - focus.x, sphere.center.z + this.centre.z - focus.z) - sphere.radius;
      mesh.visible = gap < (mesh.visible ? range + hysteresis : range);
    }
  }

  installPaving(shouldYield = () => false) {
    if (this.pavingReady) return true;
    if (this.job || !this.pavingArrays || !this.surfaces) return false;
    this.installJob ??= this.installation();
    for (;;) {
      const step = this.installJob.next();
      if (step.done) { this.installJob = null; return true; }
      if (step.value === WAIT_FOR_DRAW_PREPARATION) return false;
      if (shouldYield()) return false;
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.residency?.release(this);
    this.cellStreamer?.release(this);
    this.roomIndex = this.roomMeshes = null;
    this.installJob?.return();
    this.job?.return();
    this.job = null;
    this.installJob = null;
    // A streamed cell's materials outlive its meshes.
    const materials = new Set(this.interiorMaterials?.values());
    this.review?.dispose();
    for (const child of new Set([...(this.stagedMeshes ?? []), ...this.paving.children])) {
      if (child.userData?.reviewShell) continue;
      // A sprite's quad is three's own, shared by every sprite there is.
      if (!child.isSprite) child.geometry.dispose();
      for (const material of Array.isArray(child.material) ? child.material : [child.material]) materials.add(material);
    }
    for (const material of materials) material.dispose();
    this.stagedMeshes = null;
    this.interiorArrays = null;
    this.foundationArrays = null;
    this.pavingArrays = null;
    this.surfaceResidencyMeshes = [];
    this.paving.clear();
    this.paving.removeFromParent();
    this.releaseSurfaces();
  }
}
