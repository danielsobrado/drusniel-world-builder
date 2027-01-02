import { frame } from '../../../../config/FrameArchitecture.js';
import { DRAW_PRIORITY } from '../../../../render/preparation/DrawPreparationPriority.js';
import { StreetWait } from './TownDemand.js';
import { paneLayout } from './SettlementPaneLayout.js';
import { finish } from '../../../../config/VisualFinish.js';
import { paneFrames } from '../../../../labs/paneFrames.js';
import { DEFAULT_SETTLEMENT_VISUAL_QUALITY } from '../../../../config/SettlementVisualQualityConfig.js';
import { canDispatchPrototype, packedMeshBytes, takeNearestBuilt } from './SettlementPrototypeBudget.js';
import * as THREE from 'three/webgpu';
import { materialColor } from 'three/tsl';
import { createInstancedRenderers, disposeInstancedRenderers } from '../../../stylized/lod/StylizedLodRuntime.js';
import { normalizeProceduralRecipe } from '../../../workshop/ProceduralAssetStore.js';
import { createTownSnowMaterial } from '../snow/TownSnowMaterial.js';
import { snowSettlementMaterial } from './SettlementSnow.js';
import { createWorkshopMaterials, hasPlasterWalls } from '../../../workshop/ProceduralWorkshopMaterials.js';
import { withWorkshopSurfaceOverrides } from '../../../workshop/ProceduralWorkshopSurfaceOverrides.js';
import { buildingRecipe } from '../SettlementBuildingCatalog.js';
import { isGrownKind } from '../grown/GrownKinds.js';
import { createGrownMaterials, familyOfSlot } from '../grown/GrownMaterials.js';
import { isTrimKind } from '../SettlementTrim.js';
import { isAuthoredKind } from '../SettlementAuthoredKinds.js';
import { SettlementAuthoredLoads } from './SettlementAuthoredLoads.js';
import { isStoneKind } from '../SettlementStones.js';
import { lightSettlementMaterials } from './SettlementDusk.js';
import { gradeSettlementMaterial } from './SettlementGrade.js';
import { dressedHouseRecipe } from './SettlementWallFinish.js';
import { buildSettlementMeshData } from './SettlementMeshData.js';
import { SettlementMeshWorkerClient } from './SettlementMeshWorkerClient.js';
import { createSettlementStoneMaterial } from './SettlementStoneMaterial.js';
import { createSettlementTrimParts } from './SettlementTrimMesh.js';
import { SettlementTierPublication } from './SettlementTierPublication.js';
import { SettlementMaterialCanon } from './SettlementMaterialCanon.js';
import { SettlementDrawGroups } from './SettlementDrawGroups.js';
import { createDitheredMaterial } from '../../../stylized/lod/StylizedDitheredMaterial.js';
import { PerfCounters } from '../../../performance/qa/PerfCounters.js';

const MIN_CAPACITY = 8;
/** Variants a worker is asked for at once when it does not say how many it takes. */
const WORKER_REQUESTS = 2;
/** Meshes whose shaders are being built in the background at once. */
const PRECOMPILE_AT_ONCE = 3;

function geometryFrom(packed) {
  const geometry = new THREE.BufferGeometry();
  for (const [name, { array, itemSize, normalized }] of Object.entries(packed.attributes)) {
    geometry.setAttribute(name, new THREE.BufferAttribute(array, itemSize, normalized));
  }
  if (packed.index) geometry.setIndex(new THREE.BufferAttribute(packed.index, 1));
  return geometry;
}

/**
 * The meshes a settlement style needs, built on demand and shared by every
 * placement: one instanced renderer set per pooled variant and tier.
 *
 * A variant's geometry is generated in a worker (SettlementMeshData); `advance`
 * then installs one finished variant a call — materials, instanced renderers,
 * the upload — and the view draws what exists so far. Without a worker the
 * generation happens here instead, one variant a call. Trim is always made here.
 *
 * The worker supplies validated reduced-detail tiers. When no safe reduction
 * exists, the complete near mesh remains visible at all distances.
 */
export class SettlementPrototypePool {
  constructor({ root, renderer, worker = new SettlementMeshWorkerClient(), getDrawPreparation = () => null, drawGroups = true, budget = DEFAULT_SETTLEMENT_VISUAL_QUALITY.prototypes, baseUrl = '/', authored = null }) {
    this.root = root;
    this.budget = budget;
    this.renderer = renderer;
    this.canon = new SettlementMaterialCanon();
    this.plainStone = Symbol('untextured stone');
    this.groups = new SettlementDrawGroups({ root, renderer, enabled: drawGroups, getPreparation: getDrawPreparation });
    /** Workshop material → the one instance material its renderers share, and the entries using it. */
    this.instanceMaterials = new Map();
    this.retirementVersion = 0;
    this.publications = new SettlementTierPublication(root, getDrawPreparation,
      meshes => { disposeInstancedRenderers(root, [meshes]); this.retirementVersion++; });
    /** New meshes, hidden: first waiting for their shaders, then for `reveal` to show them a few at a time. */
    this.uncompiled = [];
    this.compiling = 0;
    this.unrevealed = [];
    this.worker = worker;
    this.entries = new Map();
    this.queue = [];
    this.promoting = new Set();
    this.streetWait = new StreetWait();
    this.queueSortDirty = false;
    /** Generated, not yet installed: `{ entry, data }`. */
    this.built = [];
    /** `buildStoneMeshData` for when there is no worker, or why it could not be had. Fetched then: the library behind it is no part of startup. */
    this.stones = null;
    /** Downloaded props (SettlementAuthoredKinds): their scenes load off the frame, then install like stone. */
    this.authored = authored ?? new SettlementAuthoredLoads({ renderer, baseUrl });
  }

  /**
   * Ask for a pooled variant, dressed in `surfaces` (the sets of the town
   * asking). `key` must already tell two dressings apart. Idempotent; the
   * nearest requests are built first.
   */
  /** `count`: placements that will draw this variant, so its tiers start that big. */
  request(key, { style, kind, variant, surfaces, architecture = null }, priority, count = 0, needNear = true, pass = null) {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { key, style, kind, variant, surfaces, architecture, priority, state: 'queued', near: null, far: null, failed: null };
      entry.queuedAt = performance.now();
      entry.needNear = needNear;
      entry.pass = pass;
      this.entries.set(key, entry);
      this.queue.push(entry);
      this.queueSortDirty = true;
    } else if (priority < entry.priority || (frame.townPredict && pass !== null && entry.pass !== pass)) {
      entry.pass = pass;
      entry.priority = priority;
      if (entry.state === 'queued') this.queueSortDirty = true;
    }
    if (count > (entry.capacity ?? 0)) entry.capacity = count;
    if (needNear) entry.needNear = true;
    this.requestStreet(entry);
    if (entry.street && count > (entry.street.capacity ?? 0)) entry.street.capacity = count;
    if (entry.street?.state === 'queued' && entry.priority !== entry.street.priority) {
      entry.street.priority = entry.priority;
      this.queueSortDirty = true;
    }
    return entry;
  }

  requestStreet(entry) {
    if (!entry.needNear || entry.state !== 'ready' || entry.near || !entry.far || entry.street) return;
    const { key, style, kind, variant, surfaces, architecture, priority, capacity } = entry;
    const street = { key, style, kind, variant, surfaces, architecture, priority, capacity, owner: entry, state: 'queued', near: null, far: null,
      ownedMaterials: null, queuedAt: performance.now() };
    entry.street = street;
    this.queue.push(street);
    this.queueSortDirty = true;
    PerfCounters.inc('townStreetRequests');
  }

  loadStones() {
    this.stonesLoading ??= import('./SettlementStoneMesh.js')
      .then(({ buildStoneMeshData }) => { this.stones = buildStoneMeshData; }, (error) => { this.stones = () => { throw error; }; });
  }

  get(key) {
    const entry = this.entries.get(key);
    return entry?.state === 'ready' ? entry : null;
  }

  getQueueStatus() {
    return { queued: this.queue.length, inFlight: this.worker.inFlight, built: this.built.length,
      pendingMeshBytes: this.built.reduce((sum, item) => sum + item.bytes, 0),
      maxOutstandingBuilds: this.budget.maxOutstandingBuilds, maxPendingMeshBytes: this.budget.maxPendingMeshMiB * 1024 ** 2 };
  }

  /** Variants asked for and not yet drawable. */
  get pending() {
    return this.queue.length + this.worker.inFlight + this.built.length + this.authored.pending + this.promoting.size;
  }

  isLive(entry) {
    return this.entries.get(entry.key) === (entry.owner ?? entry);
  }

  fail(entry, error) {
    if (!this.isLive(entry)) return;
    // One recipe the generator refuses must not empty the town.
    entry.state = 'failed';
    entry.failed = error;
    console.warn(`Settlement variant ${entry.key} could not be generated.`, error);
  }

  /** The nearest queued entry `accept` takes, removed from the queue. */
  take(accept) {
    if (frame.townPredict && this.queue.length) {
      const cutoff = performance.now() - frame.town.ageMs;
      let oldest = null;
      for (const candidate of this.queue) {
        if (candidate.queuedAt < cutoff && (!oldest || candidate.queuedAt < oldest.queuedAt)
            && this.isLive(candidate) && accept(candidate)) oldest = candidate;
      }
      if (oldest) return this.queue.splice(this.queue.indexOf(oldest), 1)[0];
    }
    if (this.queueSortDirty) {
      this.queue.sort((left, right) => right.priority - left.priority);
      this.queueSortDirty = false;
    }
    for (let index = this.queue.length - 1; index >= 0; index -= 1) {
      if (!this.isLive(this.queue[index])) { this.queue.splice(index, 1); continue; }
      if (accept(this.queue[index])) return this.queue.splice(index, 1)[0];
    }
    return null;
  }

  /** Hands the worker the nearest variants it is not already generating. */
  dispatch() {
    while (this.worker.available && this.worker.inFlight < (this.worker.capacity ?? WORKER_REQUESTS)
      && canDispatchPrototype(this.worker.inFlight, this.built, this.budget)) {
      const entry = this.take((candidate) => !isTrimKind(candidate.kind) && !isAuthoredKind(candidate.kind));
      if (!entry) return;
      entry.state = 'building';
      PerfCounters.inc('townVariantQueueMs', performance.now() - entry.queuedAt);
      const tier = entry.owner ? 'near' : !entry.needNear && this.worker.canSplit?.(entry.kind, entry.variant) ? 'far' : null;
      if (tier === 'far') PerfCounters.inc('townShellRequests');
      this.worker.build(entry.style, entry.kind, entry.variant, entry.architecture, { priority: entry.priority, tier }).then(
        (data) => {
          if (!this.isLive(entry)) return;
          const bytes = packedMeshBytes(data);
          this.built.push({ entry, data, bytes });
          PerfCounters.inc('settlementPrototypeTransferBytes', bytes);
        },
        (error) => {
          // A worker that died takes nothing with it: the variant is generated here instead.
          if (!this.isLive(entry)) return;
          if (this.worker.available) this.fail(entry, error);
          else {
            entry.state = 'queued';
            this.queue.push(entry);
            this.queueSortDirty = true;
          }
        },
      );
    }
  }

  /**
   * One unit of main-thread work: install a variant the worker finished, or
   * generate one here (trim always; everything, if there is no worker).
   * Returns whether a variant became drawable.
   */
  advance() {
    this.dispatch();
    this.authored.start(() => this.take((candidate) => isAuthoredKind(candidate.kind)), (entry) => this.isLive(entry),
      (entry, error) => this.fail(entry, error));
    const loaded = this.authored.next((entry) => this.isLive(entry));
    if (loaded) return this.complete(loaded.entry, () => this.installAuthored(loaded.entry, loaded));
    const finished = takeNearestBuilt(this.built);
    if (finished) return this.complete(finished.entry, () => this.install(finished.entry, finished.data));
    const entry = this.take(({ kind }) => {
      if (isTrimKind(kind)) return true;
      if (this.worker.available || isAuthoredKind(kind)) return false;
      if (!isStoneKind(kind) || this.stones) return true;
      this.loadStones();
      return false;
    });
    if (!entry) return false;
    return this.complete(entry, () => (isTrimKind(entry.kind) ? this.installTrim(entry) : this.install(entry, this.generate(entry))));
  }

  /** The worker's work, done here because there is no worker. */
  generate({ style, kind, variant, architecture }) {
    return (isStoneKind(kind) ? this.stones(style, kind, variant) : buildSettlementMeshData(style, kind, variant, architecture)).data;
  }

  complete(entry, build) {
    if (!this.isLive(entry)) return false;
    const started = performance.now();
    try {
      build();
      entry.state = 'ready';
      if (entry.owner) this.promoting.add(entry);
      else this.requestStreet(entry);
      return true;
    } catch (error) {
      this.fail(entry, error);
      return false;
    } finally {
      const elapsed = performance.now() - started;
      PerfCounters.inc('settlementGeometryPrepMs', elapsed);
      if (isStoneKind(entry.kind)) PerfCounters.inc('settlementStonePrepMs', elapsed);
    }
  }

  /** Materials and instanced renderers for generated mesh data. */
  install(entry, data) {
    if (isStoneKind(entry.kind)) {
      const shared = frame.gpuStoneGroups && this.groups.wanted && this.renderer?.backend?.isWebGPUBackend;
      const material = shared
        ? this.canon.acquire(entry, entry.surfaces?.stone ?? this.plainStone, () => createSettlementStoneMaterial(entry.surfaces))
        : createSettlementStoneMaterial(entry.surfaces);
      const [near, far] = [data.near, data.far].map((parts) => parts?.map((part) => ({ geometry: geometryFrom(part), material })));
      this.installParts(entry, near, far, shared);
      return;
    }
    const source = buildingRecipe(entry.style, entry.kind, entry.variant, { architecture: entry.architecture });
    const formed = source.archetype === 'formed', recipe = formed ? source : dressedHouseRecipe(normalizeProceduralRecipe(source), entry.surfaces);
    const plastered = isGrownKind(source.variant) || hasPlasterWalls(recipe);
    // The same call the generator makes, here so the materials are born on the
    // thread that owns the textures — dressed in the town's own surface sets.
    const made = formed ? createGrownMaterials(recipe, entry.surfaces)
      : withWorkshopSurfaceOverrides(entry.surfaces, () => createWorkshopMaterials(recipe));
    // Equal materials across variants are one (SettlementMaterialCanon); only new ones are decorated.
    const palette = entry.surfaces?.palette;
    const windows = finish.panes && source.archetype === 'house' ? paneLayout(entry.style.key, entry.kind, entry.variant) : [];
    const mapped = windows.length > 0;
    const relief = new Set();
    if (finish.craft) {
      for (const part of [...data.near, ...(data.far ?? [])]) {
        if (part.attributes.houseRelief && (part.slot === 'roof' || part.slot === 'wood')) relief.add(part.slot);
      }
    }
    entry.finishScopes = {
      recess: mapped ? 'mapped' : null,
      ...Object.fromEntries(['wood', 'stone', 'mortar', 'roof'].map(slot => [slot, `${palette ?? ''}:${relief.has(slot)}`])),
    };
    const { materials, fresh, unshared } = this.canon.adopt(entry, made, plastered);
    entry.ownedMaterials = unshared;
    lightSettlementMaterials(fresh, mapped);
    for (const [slot, material] of Object.entries(fresh)) {
      gradeSettlementMaterial(material, familyOfSlot(slot), { plastered, bakedAo: true, palette, relief: relief.has(slot) });
      snowSettlementMaterial(material, familyOfSlot(slot));
    }
    // A masonry far shell keeps its own slots: its UVs are laid out for the mortar
    // set, and the stone set on them stretched into flat grey swirls (2026-12-01 A/B).
    const part = packed => {
      const geometry = geometryFrom(packed);
      if (packed.slot === 'snow') return { slot: 'snow', geometry, material: this.canon.acquire(entry, 'roof-snow', createTownSnowMaterial) };
      if (!relief.has(packed.slot)) {
        geometry.deleteAttribute('houseRelief');
      } else if (!geometry.hasAttribute('houseRelief')) {
        geometry.setAttribute('houseRelief', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count), 1));
      }
      if (mapped && packed.slot === 'recess' && !packed.attributes.paneFrame) {
        const { position, normal } = geometry.attributes;
        const frames = paneFrames(position.array, normal.array, windows, entry.kind, source.seed);
        geometry.setAttribute('paneFrame', new THREE.BufferAttribute(frames, 4));
      }
      return { slot: packed.slot, geometry, material: materials[packed.slot] ?? materials.stone };
    };
    const near = data.near.map(part);
    if (frame.streetCull && data.streetFaces) {
      for (const [index, item] of near.entries()) {
        const material = item.material;
        // Opaque PBR wall materials use StylizedDitheredMaterial's maskNode + alphaTest for LOD fade;
        // solidFaces() already excludes foliage/recess, and StreetOcclusion.collect() enforces instanceDither.x === 1.
        if (!material.alphaMap && !material.opacityNode && !material.transparent
            && material.opacity === 1 && !material.positionNode && material.depthWrite !== false) {
          item.streetFaces = data.streetFaces[index];
        }
      }
    }
    let far = data.far ? data.far.map(part) : null;
    if (entry.owner && far) {
      for (const { geometry } of far) geometry.dispose();
      far = null;
    }
    entry.houseLod = data.houseLod ?? null;
    if (entry.houseLod) {
      PerfCounters.inc(entry.houseLod.accepted ? 'settlementHouseLodAccepted' : 'settlementHouseLodRejected');
      if (entry.houseLod.accepted) PerfCounters.inc('settlementHouseLodTrianglesSaved', entry.houseLod.nearTriangles - entry.houseLod.farTriangles);
    }
    try {
      entry.near = near.length ? this.createTier(entry, 'near', near, true, true) : null;
      // Far buildings sit past nearOut (84 m) and have ground-contact AO shading;
      // skipping shadow casting avoids redrawing distant cities into every cascade.
      entry.far = far ? this.createTier(entry, 'far', far, false, true) : null;
    } catch (error) {
      for (const tier of [entry.near, entry.far]) if (tier) this.publications.release(tier);
      entry.near = null;
      entry.far = null;
      this.releaseMaterials(entry);
      throw error;
    } finally {
      // The instanced renderers hold their own geometry copies. Materials and
      // textures stay: the renderers' materials share them.
      for (const { geometry } of new Set([...near, ...(far ?? [])])) geometry.dispose();
    }
  }

  /** Stone and trim are a few hundred triangles at most: one tier serves every distance. A large rock brings a second. */
  installTrim(entry) {
    if (!frame.gpuTrimGroups || !this.groups.wanted || !this.renderer?.backend?.isWebGPUBackend) {
      return this.installParts(entry, createSettlementTrimParts(entry));
    }
    try {
      const parts = createSettlementTrimParts(entry, (role, set, create) => {
        const key = JSON.stringify(['trim', entry.kind, role, !!set, set?.color?.uuid, set?.normal?.uuid, set?.arm?.uuid]);
        return this.canon.acquire(entry, key, create);
      });
      return this.installParts(entry, parts, null, true);
    } catch (error) {
      this.canon.release(entry);
      throw error;
    }
  }

  installParts(entry, parts, far = null, shared = false) {
    entry.ownedMaterials = shared ? null : [...new Set(parts.map(({ material }) => material))];
    try {
      entry.near = this.createTier(entry, 'near', parts, true, shared);
      if (far) entry.far = this.createTier(entry, 'far', far, false, shared);
    } catch (error) {
      if (entry.near) this.publications.release(entry.near);
      entry.near = null;
      this.releaseMaterials(entry);
      throw error;
    } finally {
      for (const { geometry } of [...parts, ...(far ?? [])]) geometry.dispose();
    }
  }

  /**
   * A downloaded prop, graded and snowed as its family of town material. Small
   * and few: one tier, casting shadows, at every distance it is drawn.
   */
  installAuthored(entry, { parts, family }) {
    const materials = [...new Set(parts.map(({ material }) => material))];
    entry.ownedMaterials = materials;
    entry.ownedTextures = [...new Set(materials.flatMap((material) =>
      ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'].map((slot) => material[slot]).filter(Boolean)))];
    for (const material of materials) {
      gradeSettlementMaterial(material, family, { plastered: false });
      snowSettlementMaterial(material, family);
    }
    try {
      entry.near = this.createTier(entry, 'near', parts, true);
    } catch (error) {
      this.releaseMaterials(entry);
      throw error;
    } finally {
      for (const { geometry } of parts) geometry.dispose();
    }
  }

  /** `grouped`: the tier's meshes join the draw groups of their shared materials. */
  createTier(entry, tier, parts, castShadow, grouped = false) {
    const name = `settlement-${entry.key}-${tier}`;
    // The dithered instance material scales an explicit colour node by each
    // instance's variation; this one is the material's own colour, unchanged.
    for (const { material } of parts) material.colorNode ??= materialColor;
    // Every instance carries its town's snow (SettlementSnow) in `instanceBiomeLook.w`.
    // Sized for every placement up front: growing mid-approach staged a replacement
    // tier, and the skyline covered the whole town until it was published.
    let capacity = MIN_CAPACITY;
    while (capacity < (entry.capacity ?? 0)) capacity *= 2;
    const [meshes] = createInstancedRenderers({
      root: this.root,
      renderer: this.renderer,
      partsByPrototype: [parts.map((part) => ({ ...part, instanceBiomeLook: true,
        instanceMaterial: grouped ? this.instanceMaterial(entry, part.material) : undefined }))],
      capacity,
      reuseVertexArrays: true,
      name,
      castShadow,
      timedFade: true,
    });
    const result = { meshes, capacity, castShadow, name, grouped, materials: parts.map(({ material }) => material) };
    if (grouped) for (const [index, mesh] of meshes.entries()) {
      if (parts[index].streetFaces?.length) mesh.userData.streetFaces = parts[index].streetFaces;
      this.groups.add(mesh);
    }
    // A street tier replaces the shell on screen; behind ordinary streaming it waited seconds after it was built.
    const priority = frame.streetTierFirst && entry.owner ? DRAW_PRIORITY.CRITICAL : undefined;
    if (!this.publications.stage(result, null, false, priority)) this.stage(meshes);
    return result;
  }

  /**
   * The instance material every grouped renderer of `source` draws with, so the
   * renderers and their draw group (SettlementDrawGroup) build one shader. The
   * pool disposes it once no entry uses it.
   */
  instanceMaterial(entry, source) {
    let shared = this.instanceMaterials.get(source);
    if (!shared) {
      // Built as StylizedLodRuntime builds each renderer's own: a settlement part has no tree kind.
      const material = createDitheredMaterial(source, { timedFade: true });
      material.userData.sharedInstanceMaterial = true;
      shared = { material, users: new Set() };
      this.instanceMaterials.set(source, shared);
    }
    shared.users.add(entry);
    return shared.material;
  }

  /**
   * The instanced meshes of one tier, grown to hold `count` instances. Growing
   * re-creates the renderers from their own geometry, or their draw group's copy of it, so a second town of the
   * same style costs a buffer, not a regeneration.
   */
  tier(entry, name, count, holdRows = false) {
    const tier = entry[name];
    if (!tier || count <= tier.capacity) return tier;
    let capacity = tier.capacity;
    while (capacity < count) capacity *= 2;
    const sources = tier.meshes.map((mesh, index) => ({ geometry: mesh.geometry, material: tier.materials[index], instanceBiomeLook: true,
      instanceMaterial: tier.grouped ? this.instanceMaterial(entry, tier.materials[index]) : undefined }));
    const [meshes] = createInstancedRenderers({
      root: this.root,
      renderer: this.renderer,
      partsByPrototype: [sources],
      capacity,
      reuseVertexArrays: true,
      name: tier.name,
      castShadow: tier.castShadow,
      timedFade: true,
    });
    const result = { ...tier, meshes, capacity, publication: null };
    if (tier.grouped) for (const [index, mesh] of meshes.entries()) {
      mesh.userData.streetFaces = tier.meshes[index].userData.streetFaces;
      this.groups.returnGeometry(tier.meshes[index], mesh);
      this.groups.add(mesh);
    }
    if (!this.publications.stage(result, tier, holdRows)) {
      this.publications.release(tier);
      this.stage(meshes);
    }
    entry[name] = result;
    return result;
  }

  /**
   * Hold new meshes back from the frame they were made in. A mesh compiles its
   * shader pipeline the first time it is drawn, and a variant is nine or so new
   * materials: drawn together they cost one long frame, shown two a frame they
   * do not. The streamed draw-preparation queue is not used for this — it only
   * runs on spare frame time and keeps what it has not reached hidden, which on
   * a frame with none would hide a town for good — so the meshes are also
   * marked to be left out of it.
   */
  stage(meshes) {
    for (const mesh of meshes) {
      mesh.visible = false;
      mesh.userData.skipWarmup = true;
      this.uncompiled.push(mesh);
    }
  }

  /**
   * Ask the renderer to build a held-back mesh's shaders off the frame. The
   * mesh is shown to the compile pass alone: `compileAsync` gathers what is
   * visible when it is called and builds pipelines for it in the background.
   */
  precompile(mesh, camera, scene) {
    const started = performance.now();
    const wasVisible = mesh.visible;
    const ready = () => {
      this.compiling -= 1;
      PerfCounters.inc('settlementShaderCompileMs', performance.now() - started);
      PerfCounters.inc('settlementShadersCompiled');
      if (mesh.parent && !mesh.visible) this.unrevealed.push(mesh);
    };
    this.compiling += 1;
    mesh.visible = true;
    let compiled;
    try {
      compiled = this.renderer.compileAsync(mesh, camera, scene);
    } catch {
      compiled = null;
    } finally {
      mesh.visible = wasVisible;
    }
    // A renderer that cannot precompile just shows the mesh and compiles it then.
    Promise.resolve(compiled).then(ready, ready);
  }

  /**
   * Show up to `count` of the meshes held back, and start compiling the next
   * few. Call once a frame.
   */
  reveal(count, camera = null, scene = null) {
    this.publications.advance(count);
    while (this.uncompiled.length > 0 && this.compiling < PRECOMPILE_AT_ONCE) {
      const mesh = this.uncompiled.shift();
      if (!mesh.parent) continue;
      if (camera && scene && typeof this.renderer?.compileAsync === 'function') this.precompile(mesh, camera, scene);
      else this.unrevealed.push(mesh);
    }
    for (let shown = 0; shown < count && this.unrevealed.length > 0;) {
      const mesh = this.unrevealed.shift();
      // A mesh grown or released since it was staged is no longer in the scene.
      if (!mesh.parent) continue;
      mesh.visible = !mesh.isInstancedMesh || mesh.count > 0;
      mesh.userData.published = true;
      shown += 1;
    }
    let changed = false;
    for (const street of this.promoting) {
      if (!street.near || street.near.publication || !street.near.meshes.every(mesh => mesh.userData.published)) continue;
      this.streetWait.record(performance.now() - street.queuedAt);
      PerfCounters.set('townStreetReadyP95Ms', this.streetWait.p95);
      street.owner.near = street.near;
      street.near = null;
      this.promoting.delete(street);
      changed = true;
      PerfCounters.inc('townStreetPromotions');
    }
    return changed;
  }

  releaseMaterials(entry) {
    this.canon.release(entry);
    if (entry.ownedMaterials) {
      for (const material of entry.ownedMaterials) material.dispose?.();
      entry.ownedMaterials = null;
    }
    for (const texture of entry.ownedTextures ?? []) texture.dispose();
    entry.ownedTextures = null;
    for (const [source, shared] of this.instanceMaterials) {
      if (!shared.users.delete(entry) || shared.users.size) continue;
      shared.material.dispose();
      this.instanceMaterials.delete(source);
    }
  }

  release(entry) {
    if (!this.isLive(entry)) return;
    for (const tier of [entry.near, entry.far]) if (tier) this.publications.release(tier);
    if (entry.street) {
      this.promoting.delete(entry.street);
      if (!entry.near && entry.street.near) this.publications.release(entry.street.near);
      this.releaseMaterials(entry.street);
    }
    entry.near = null;
    entry.far = null;
    this.releaseMaterials(entry);
    // Whoever still holds the entry must see it is gone, not a ready one with no meshes.
    entry.state = 'released';
    this.entries.delete(entry.key);
  }

  /** Drop every variant whose key `keep` rejects: the meshes of towns left behind. */
  prune(keep) {
    for (const entry of [...this.entries.values()]) if (!keep(entry.key)) this.release(entry);
    this.queue = this.queue.filter((entry) => this.isLive(entry));
    this.built = this.built.filter(({ entry }) => this.isLive(entry));
    this.authored.prune((entry) => this.isLive(entry));
    this.unrevealed = this.unrevealed.filter((mesh) => mesh.parent);
    this.uncompiled = this.uncompiled.filter((mesh) => mesh.parent);
  }

  /** Forget every variant. The worker stays: the pool is reused across worlds. */
  clear() {
    this.prune(() => false);
    this.worker.clearGeometry?.();
    this.streetWait = new StreetWait();
    this.canon.clear();
    this.groups.clear();
  }

  dispose() {
    this.clear();
    this.groups.dispose();
    this.authored.dispose();
    this.worker.dispose();
  }
}
