import { releaseSettledRooms } from './interior/InteriorCellStage.js';
import { settlementLamps } from './SettlementLamps.js';
import { finish, paletteFor } from '../../../../config/VisualFinish.js';
import * as THREE from 'three/webgpu';
import { attribute, vec3 } from 'three/tsl';
import { settlementPavingJob } from '../paving/SettlementPavingGeometry.js';
import { SHADE_LAYER } from '../paving/SettlementPavingGeometry.js';
import { createPavingMaterial, createShadeMaterial } from '../paving/SettlementPavingMaterial.js';
import { DOOR_GLOW_LAYER } from '../paving/DoorGlow.js';
import { dwellingSeed } from './SettlementDusk.js';
import { createDoorGlowMaterial } from '../paving/DoorGlowMaterial.js';
import { dressingFor, SETTLEMENT_SURFACE_SETS, TIMBER_TONES } from '../surfaces/SettlementDressing.js';
import { loadInteriorProps } from './interior/RoomProps.js';
import { isGrownKind } from '../grown/GrownKinds.js';
import { createInteriorMeshes } from './interior/InteriorMeshes.js';
import { createSettlementTerrainHeightSampler, settlementFoundationJob } from './SettlementFoundationGeometry.js';
import { gradeTownMaterial } from '../../../../render/materials/townGrade.js';
import { settlementDoorwayJob, settlementInteriorJob } from './SettlementInteriorGeometry.js';
import { buildingCharacter } from '../../../stylized/surfaceCharacter/characterRule.js';
import { biomeSampler, townBuildingCharacter, townSnow } from './SettlementClimate.js';
import { anyRoomSeen, roomDoorways } from './interior/RoomDoorways.js';
import { growsIn } from '../SettlementPlanting.js';
import { settlementPlacementsJob } from './SettlementPlacements.js';
import { prepareSurfaceJob } from './SettlementPreparationJobs.js';
import { createSettlementHaze, createSettlementSmoke } from './SettlementSmoke.js';
import { stagedDrawPublication, WAIT_FOR_DRAW_PREPARATION } from '../../../../render/preparation/StagedDrawPublication.js';

const UP = new THREE.Vector3(0, 1, 0);
/** Share of a loose stone's size sunk into the ground, so it sits in the soil rather than on it. */
const STONE_SINK = 0.06;

/**
 * Ground height at a plan-space point, as the terrain mesh draws it: the
 * generator's height at the corners of the triangle the point falls in.
 * Sampling the height function itself between vertices would follow a surface
 * the mesh does not have, and paving would dip under it on every slope.
 */
function terrainHeightSampler(generator, settlement, tileSize) {
  return createSettlementTerrainHeightSampler((x, z) => generator.sampleHeight(x, z), settlement, tileSize);
}

/** Moss, grime and wear of plinths, steps and terraces: the soft growth of the houses they carry, and less of it, being walked on. */
const FOUNDATION_WEATHER = Object.freeze([0.6, 0.9, 1]);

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
  // Its corners move only towards the eye (layOverGround), so its bounds still tell what hides it.
  mesh.userData.occlusionPadding = 0;
  // Not for the streamed draw-preparation queue: it hides what it has not reached.
  mesh.userData.skipWarmup = true;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/** Layers laid over the paving, with a material of their own. */
const OVERLAYS = Object.freeze({ [SHADE_LAYER]: createShadeMaterial, [DOOR_GLOW_LAYER]: createDoorGlowMaterial });

/** Which role of a dressing each paving layer is laid in. */
const LAYER_ROLE = Object.freeze({ earth: 'earth', cobble: 'cobble', flagstone: 'flagstone' });

/** Preparation is waiting on the prop pack: give the frame back rather than spin. */
const WAIT_FOR_PROPS = Symbol('wait for interior props');
const WAIT_FOR_ROOMS = 'wait-for-rooms';

/**
 * One settlement as the view holds it: its dressing, its placements and its
 * paving. The dressing's textures load in parallel from the moment the site is
 * adopted; placements and paving geometry are prepared in slices by `advance`,
 * because each needs terrain height samples.
 */
export class SettlementSite {
  constructor({ entry, plan, generator, tileSize, library, review = null, construction = null, residency = null, cellStreamer = null, getDrawPreparation = () => null, snowGroundByTile = [], buildingCharacterByTile = null, townPlants = true }) {
    this.getDrawPreparation = getDrawPreparation;
    this.id = entry.settlement.id;
    this.settlement = entry.settlement;
    this.plan = plan;
    this.review = review;
    this.residency = residency;
    residency?.decorate?.(this);
    this.roomIndex = residency?.index(this, generator, tileSize);
    this.cellStreamer = cellStreamer;
    cellStreamer?.attach(this);
    const preference = plan.profile.hasRegionalIdentity ? plan.profile.recipe?.architecture?.dressingPreference : null;
    this.dressing = dressingFor(entry.settlement, plan.profile.style, preference, { grown: plan.buildings.some(({ kind }) => isGrownKind(kind)) });
    const { timberTone, timber, plaster, stone, rubble, roof } = this.dressing;
    this.buildingDressingKey = [timberTone, timber, plaster, stone, rubble, roof].join('|');
    const palette = finish.palette ? paletteFor(plan.profile.identity?.loreRealm) : null;
    if (palette) this.buildingDressingKey += `|${palette}`;
    this.poolPrefix = `${this.buildingDressingKey}|${plan.profile.style.key}|`;
    this.surfaces = null;
    this.dressed = false;
    this.disposed = false;
    const { surfaces: loading, release } = library.acquire(this.dressing);
    this.releaseSurfaces = release;
    loading.then((surfaces) => {
      if (!this.disposed) this.surfaces = Object.freeze({ ...surfaces, palette, timberTint: TIMBER_TONES[this.dressing.timberTone] });
    }, (error) => {
      if (this.disposed) return;
      this.surfaceError = error;
      console.warn(`Settlement ${this.id} could not load its surface textures.`, error);
    });
    // Rooms are furnished from the scanned prop pack, fetched as the first town comes near.
    this.props = undefined;
    loadInteriorProps(library.base).then((props) => { this.props = props; });
    this.centre = { x: entry.settlement.cellX * tileSize, z: -entry.settlement.cellZ * tileSize };
    /** The snow lying on this town (SettlementSnow) and what its biomes grow on walls. */
    this.snow = townSnow(generator, entry.settlement, snowGroundByTile);
    this.townPlants = townPlants;
    this.buildingBiome = townBuildingCharacter(generator, entry.settlement, buildingCharacterByTile);
    this.placements = null;
    this.smithies = [];
    this.paving = new THREE.Group();
    this.paving.name = `settlement-paving-${this.id}`;
    /** Streets and foundations are drawn; `pavingReady` follows once the rooms are too. */
    this.groundReady = false;
    this.pavingReady = false;
    this.surfaceResidencyMeshes = [];
    this.job = this.prepare(generator, tileSize, construction);
  }

  *prepare(generator, tileSize, construction) {
    const heightAt = terrainHeightSampler(generator, this.settlement, tileSize);
    const biomeAt = biomeSampler(generator, this.settlement, tileSize);
    const placements = yield* settlementPlacementsJob(this.settlement, this.plan, tileSize, heightAt,
      (kind, x, z) => this.townPlants && growsIn(kind, biomeAt(x, z)));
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
      const colorVariation = placement.small ? 1 : finish.palette ? 0.92 + placement.seed * 0.12 : 0.86 + placement.seed * 0.22;
      // rgb = its moss, grime and wear (surfaceCharacter/), w = the town's snow; one array for both
      // tiers, so a house keeps its character across its LODs.
      const biomeLook = Object.freeze([...buildingCharacter({
        seed: placement.seed, kind: placement.kind, wealthTier: placement.wealthTier, biome: this.buildingBiome,
      }), this.snow]);
      const seed = dwellingSeed(placement.kind, placement.seed);
      placement.near = { matrix, fade: 0, seed, ditherDirection: 1, colorVariation, biomeLook };
      placement.far = { matrix, fade: 0, seed, ditherDirection: -1, colorVariation, biomeLook };
      placement.shown = 0;
      placement.key = `${this.buildingDressingKey}|${placement.key}`;
      keyCounts.set(placement.key, (keyCounts.get(placement.key) ?? 0) + 1);
      if (index % 16 === 15) yield;
    }
    if (this.review) placements[this.review.index].standalone = true;
    this.keyCounts = keyCounts;
    this.placements = placements;
    this.lamps = settlementLamps(placements);
    this.smithies = placements.filter(placement => placement.kind === 'smithy');
    // Smoke needs only the plan; it rides with the paving, which shares its frame.
    const smoke = createSettlementSmoke(this.plan);
    if (smoke) this.paving.add(smoke);
    const haze = createSettlementHaze(this.plan, heightAt);
    if (haze) this.paving.add(haze);
    // Streets and foundations first: a city's rooms take minutes, and they are seen through a door.
    this.foundationArrays = yield* settlementFoundationJob(this.plan, heightAt);
    yield;
    const tileMetres = Object.fromEntries(Object.entries(LAYER_ROLE)
      .map(([layer, role]) => [layer, SETTLEMENT_SURFACE_SETS[this.dressing[role]].tileMetres]));
    const pavingArrays = yield* settlementPavingJob(this.plan, heightAt, tileMetres);
    for (const arrays of pavingArrays) yield* prepareSurfaceJob(arrays, true);
    if (this.foundationArrays) yield* prepareSurfaceJob(this.foundationArrays, true);
    this.pavingArrays = pavingArrays;
    // Rooms wear the town's own timber, plaster and stone: built once those are in.
    while (this.props === undefined) yield WAIT_FOR_PROPS;
    const rooms = this.review
      ? { buildings: this.plan.buildings.filter((_, index) => index !== this.review.index) }
      : this.plan;
    const buildRoom = construction?.({ generator, tileSize, settlement: this.settlement, plan: this.plan });
    this.interiorArrays = this.cellStreamer
      ? yield* settlementDoorwayJob(rooms, this.props, this.cellStreamer.settings.size)
      : yield* settlementInteriorJob(rooms, this.props, buildRoom, this.roomIndex, this.residency?.profile);
    yield;
    for (const arrays of this.interiorArrays ?? []) yield* prepareSurfaceJob(arrays);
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

  /** Turns the finished streets into meshes and shows them, then the rooms once those are prepared too. */
  *installation() {
    yield* this.installGround();
    while (this.job) yield WAIT_FOR_ROOMS;
    yield* this.installRooms();
    this.pavingReady = true;
  }

  *installGround() {
    this.stagedMeshes = [];
    for (const arrays of this.pavingArrays) {
      const material = OVERLAYS[arrays.kind]?.()
        ?? createPavingMaterial(arrays.kind, this.surfaces[LAYER_ROLE[arrays.kind]], this.plan.profile.style.style, this.snow);
      const mesh = pavingMesh(arrays, material);
      // Occlusion and door light change what is under them; they must not take a shadow of their own.
      if (OVERLAYS[arrays.kind]) mesh.receiveShadow = false;
      // Earth is blended too, and lies beneath the shade.
      if (arrays.kind === 'earth') mesh.renderOrder = -1;
      // Light falls on the ground once everything on it is laid.
      if (arrays.kind === DOOR_GLOW_LAYER) mesh.renderOrder = 1;
      this.stagedMeshes.push(mesh);
      yield;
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
      gradeTownMaterial(material, 'stone', { plastered: false, heightNode: attribute('footHeight', 'float'), gathered: vec3(...FOUNDATION_WEATHER) });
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
    yield* this.publishStaged();
    this.foundationArrays = null;
    this.pavingArrays = null;
    this.groundReady = true;
  }

  *installRooms() {
    this.stagedMeshes = [];
    this.interiorMaterials = new Map();
    this.interiorSurfaces = { ...this.surfaces, props: this.props?.surface ?? null, furnishings: this.props?.furnishings ?? null };
    for (const arrays of this.interiorArrays ?? []) {
      const [mesh] = createInteriorMeshes([arrays], this.interiorSurfaces, this.interiorMaterials, {
        live: Boolean(this.lightingFor), response: this.interiorResponse, glow: this.interiorGlow,
      });
      this.stagedMeshes.push(mesh);
      yield;
    }
    if (this.roomIndex) {
      this.roomMeshes = [...this.stagedMeshes];
      for (const room of this.roomIndex.rooms) Object.assign(room, { site: this, meshes: this.roomMeshes });
    }
    if (this.review) {
      this.stagedMeshes.push(...this.review.meshes(this.props, this.surfaces));
      yield;
    }
    // Rooms are seen only through their openings; the street's doorways always draw.
    const interiors = this.stagedMeshes.filter(mesh => mesh.userData.interiorKey && !mesh.userData.interiorKey.startsWith('exterior'));
    const panels = this.stagedMeshes.filter(mesh => mesh.userData.interiorKey === 'exterior');
    yield* this.publishStaged();
    this.interiorMeshes = interiors;
    this.doorwayPanels = panels;
    this.interiorArrays = null;
  }

  *publishStaged() {
    if (this.stagedMeshes.length) {
      const preparation = this.getDrawPreparation();
      yield* stagedDrawPublication(this.paving, this.stagedMeshes, preparation);
      releaseSettledRooms(preparation?.renderer, this.stagedMeshes);
      this.paving.add(...this.stagedMeshes);
    }
    this.surfaceResidencyMeshes = [...this.surfaceResidencyMeshes ?? [], ...this.stagedMeshes];
    this.stagedMeshes = null;
  }

  /**
   * Draws a cell's room batches only within `range` metres of its bounds (hidden
   * again past `range + hysteresis`), and there only while a doorway of the cell can be
   * seen into from `eye` (RoomDoorways), where one is given. The dark panels in a
   * cell's doorways show exactly while its rooms do not.
   */
  cullInteriors(focus, range, hysteresis, eye = null) {
    const seen = new Map(), drawn = new Set();
    const hiddenFrom = (cell) => {
      const doorways = eye && cell ? (this.doorways ??= roomDoorways(this.plan.buildings, this.cellStreamer?.settings?.size)).get(cell) : null;
      if (!doorways) return false;
      if (!seen.has(cell)) seen.set(cell, anyRoomSeen(doorways, eye));
      return !seen.get(cell);
    };
    for (const mesh of this.interiorMeshes ?? []) {
      const sphere = mesh.geometry.boundingSphere;
      const gap = Math.hypot(sphere.center.x + this.centre.x - focus.x, sphere.center.z + this.centre.z - focus.z) - sphere.radius;
      const near = gap < (mesh.userData.interiorNear ? range + hysteresis : range);
      mesh.userData.interiorNear = near;
      mesh.visible = near && !hiddenFrom(mesh.userData.interiorCell);
      if (mesh.visible && mesh.userData.interiorCell) drawn.add(mesh.userData.interiorCell);
    }
    for (const panel of this.doorwayPanels ?? []) panel.visible = !drawn.has(panel.userData.interiorCell);
  }

  installPaving(shouldYield = () => false) {
    if (this.pavingReady) return true;
    if (!this.surfaces || (!this.installJob && !this.pavingArrays)) return false;
    this.installJob ??= this.installation();
    for (;;) {
      const step = this.installJob.next();
      if (step.done) { this.installJob = null; return true; }
      if (step.value === WAIT_FOR_DRAW_PREPARATION || step.value === WAIT_FOR_ROOMS) return false;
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
