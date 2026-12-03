import { drainJob } from '../world/settlements/SettlementArrayJobs.js';
import * as THREE from 'three/webgpu';

import { TOWN_LOD_DEFAULTS, TOWN_LOD_FAR, TOWN_LOD_NEAR, TOWN_LOD_SPLIT } from './TownLod.js';
import { townLook } from './TownMaterialPalette.js';
import { isTownProp } from './TownPrefabCatalog.js';
import { TownModuleInstances } from './TownModuleInstances.js';
import { decorationPointsChanged, planTownDecorations, townDecorationMetadata } from './TownDecorationAdmission.js';
import { PerfCounters } from '../performance/qa/PerfCounters.js';
import { encodeFade, fadeEndsAt, retargetFade } from '../stylized/lod/timedFade.js';

const DOOR_MODULE = 'Door_Leaf';
// A far level costs a second set of draws, so only modules the far kit makes
// meaningfully lighter get one.
const FAR_SAVING = 0.8;

function triangles(geometry) {
  if (!geometry) return 0;
  return (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
}

function simplerFar(near, far) {
  if (!far || !near.opaque) return null;
  return triangles(far.opaque) > triangles(near.opaque) * FAR_SAVING ? null : far;
}

/**
 * One town's draw objects, positioned relative to the burg anchor: per kit
 * module, InstancedMeshes of its merged geometry with the town's shared
 * material, at two levels of detail (TownModuleInstances). `setLod` draws the
 * whole town with the full kit (0) or the light far kit (1); `split` draws a big
 * town near round the viewer and far beyond; `cullInteriors`
 * keeps floors, stairs and furniture to the viewer's surroundings. Door leaves
 * are their own instances so a door can swing without touching anything else.
 */
export class TownMesh {
  constructor({ assets, palette, layout, climate = {}, deferred = false, decorationSettings = null, renderer = null, directInstanceUploads = false }) {
    this.layout = layout;
    this.directInstanceUploads = directInstanceUploads && renderer?.backend?.isWebGPUBackend === true;
    this.group = new THREE.Group();
    this.group.name = `Town ${layout.name || layout.settlementId}`;
    this.doors = null;
    this.instanceCount = 0;
    this.look = townLook(layout, climate);
    this.lod = TOWN_LOD_NEAR;
    this.lodTransition = null;
    this.nearKit = null;
    this.farKit = null;
    this.ownedMaterials = [];
    this.interiorCentre = null;
    this.modules = [];
    this.decorationSettings = decorationSettings;
    this.decorationModules = [];
    this.preparation = this.prepare(assets, palette, layout);
    if (!deferred) { drainJob(this.preparation); this.preparation = null; }
  }

  *prepare(assets, palette, layout) {
    const owned = typeof palette.createKitMaterial === 'function';
    // Shared static material for modules without a far tier, interiors, and decoration modules
    // so they never fade out during whole-town swaps or past splitRadius in split cities.
    const staticKit = palette.kitMaterial(this.look);
    const nearKit = owned ? palette.createKitMaterial(this.look, 'near') : staticKit;
    const farKit = owned ? palette.createKitMaterial(this.look, 'far') : staticKit;
    this.staticKit = staticKit;
    this.nearKit = nearKit;
    this.farKit = farKit;
    if (owned) this.ownedMaterials.push(nearKit, farKit);
    const glass = palette.glassMaterial();
    const createMeshFor = (crossFades) => (geometry, kind, count, level = 'near') => this.instanced(
      geometry,
      kind === 'glass' ? glass : (!crossFades ? staticKit : (level === 'far' ? farKit : nearKit)),
      count,
      kind === 'glass',
    );
    for (const [module, values] of layout.parts) {
      const near = assets.modules.get(module);
      if (!near) continue;
      const far = simplerFar(near, assets.farModules.get(module));
      const interior = assets.isInterior(module);
      const nearMeshes = [near.opaque, ...near.glass].filter(Boolean).map(geometry => ({ geometry }));
      const farMeshes = far ? [far.opaque, ...far.glass].filter(Boolean).map(geometry => ({ geometry })) : [];
      const isDecoration = Boolean(this.decorationSettings
        && townDecorationMetadata(module, { count: values.length / 4, nearMeshes, farMeshes, interior }, assets.kit));
      const crossFades = Boolean(far && !interior && !isDecoration);
      const instances = new TownModuleInstances({
        module,
        values,
        seeds: layout.partSeeds?.get(module) ?? null,
        near,
        far,
        interior,
        farReach: isTownProp(module) ? TOWN_LOD_DEFAULTS.propReach : Infinity,
        createMesh: createMeshFor(crossFades),
        deferred: true,
      });
      yield* this.adopt(instances);
      if (this.decorationSettings) {
        instances.decoration = townDecorationMetadata(module, instances, assets.kit);
        if (instances.decoration) this.decorationModules.push(instances);
      }
    }
    yield* this.buildDoorsJob(assets, createMeshFor(false));
  }

  *adopt(instances) {
    this.pendingModule = instances;
    yield* instances.preparation;
    this.pendingModule = null;
    instances.preparation = null;
    for (const mesh of instances.meshes) this.group.add(mesh);
    this.instanceCount += instances.count;
    this.modules.push(instances);
  }

  setLod(lod) {
    this.lod = lod;
    this.lodTransition = null;
    const mode = lod === TOWN_LOD_SPLIT ? 1 : 0;
    if (this.nearKit?.userData?.townKit?.lodFade) this.nearKit.userData.townKit.lodFade.value.set(1, mode, 1, TOWN_LOD_DEFAULTS.fadeSeconds);
    if (this.farKit?.userData?.townKit?.lodFade) this.farKit.userData.townKit.lodFade.value.set(1, mode, -1, TOWN_LOD_DEFAULTS.fadeSeconds);
    for (const instances of this.modules) if (!instances.decoration) instances.setLod(lod);
  }

  /**
   * Cross-fade a whole town between `TOWN_LOD_NEAR` and `TOWN_LOD_FAR` on the GPU clock.
   * Both kits draw only while the transition is in flight; `advanceLodTransition` hides
   * the outgoing kit once the fade completes so steady-state draw count stays unchanged.
   */
  beginLodTransition(targetLod, nowMs, fadeSeconds = TOWN_LOD_DEFAULTS.fadeSeconds) {
    const currentTarget = this.lodTransition ? this.lodTransition.target : this.lod;
    if (targetLod === currentTarget) return;
    PerfCounters.inc('townLodSwitches');
    const nearFade = this.nearKit?.userData?.townKit?.lodFade;
    const farFade = this.farKit?.userData?.townKit?.lodFade;
    const hasBoth = Boolean(nearFade && farFade && this.nearKit !== this.farKit
      && this.modules.some(m => !m.decoration && m.farMeshes.length > 0));
    if (!hasBoth || fadeSeconds <= 0 || !Number.isFinite(nowMs)) {
      if (hasBoth && fadeSeconds <= 0) PerfCounters.inc('townFadeSnaps');
      this.setLod(targetLod);
      return;
    }
    const prev = this.lodTransition;
    const nearStart = prev?.nearClock ?? { from: this.lod === TOWN_LOD_NEAR ? 1 : 0, at: nowMs, target: this.lod === TOWN_LOD_NEAR ? 1 : 0 };
    const farStart = prev?.farClock ?? { from: this.lod === TOWN_LOD_FAR ? 1 : 0, at: nowMs, target: this.lod === TOWN_LOD_FAR ? 1 : 0 };
    const nearClock = retargetFade(nearStart, targetLod === TOWN_LOD_NEAR ? 1 : 0, nowMs, fadeSeconds);
    const farClock = retargetFade(farStart, targetLod === TOWN_LOD_FAR ? 1 : 0, nowMs, fadeSeconds);
    const endsAt = Math.max(fadeEndsAt(nearClock, fadeSeconds), fadeEndsAt(farClock, fadeSeconds));
    nearFade.value.set(encodeFade(nearClock, nowMs, fadeSeconds), 0, 1, fadeSeconds);
    farFade.value.set(encodeFade(farClock, nowMs, fadeSeconds), 0, -1, fadeSeconds);
    this.lodTransition = { target: targetLod, nearClock, farClock, endsAt };
    for (const instances of this.modules) if (!instances.decoration) instances.setCrossFading(true);
  }

  /** Complete an active whole-town cross-fade once its GPU clock reaches `endsAt`. */
  advanceLodTransition(nowMs) {
    if (!this.lodTransition || nowMs < this.lodTransition.endsAt) return false;
    this.setLod(this.lodTransition.target);
    return true;
  }

  /** Update the GPU distance fade ring focus for a split city (one uniform write per frame). */
  setLodFocus(localX, localZ, splitRadius = TOWN_LOD_DEFAULTS.splitRadius, fadeBand = TOWN_LOD_DEFAULTS.splitFadeBand) {
    const inner = Math.max(0, splitRadius - fadeBand);
    const outer = splitRadius + fadeBand;
    const active = fadeBand > 0 && outer > inner;
    for (const kit of [this.nearKit, this.farKit]) {
      const data = kit?.userData?.townKit;
      if (!data) continue;
      data.lodFocus.value.set(localX, localZ, inner, outer);
      if (this.lod === TOWN_LOD_SPLIT) data.lodFade.value.y = active ? 1 : 0;
    }
  }

  /** A big town: near kit within `radius` of the town-local point (x, z), far kit beyond. */
  split(x, z, radius, fadeBand = 0) {
    drainJob(this.splitJob(x, z, radius, null, fadeBand));
  }

  *splitJob(x, z, radius, budget = null, fadeBand = 0) {
    this.lod = TOWN_LOD_SPLIT;
    this.lodTransition = null;
    if (fadeBand > 0) this.setLodFocus(x, z, radius, fadeBand);
    for (const instances of this.modules) { if (!instances.decoration) yield* instances.splitJob(x, z, radius, budget, fadeBand); yield; }
    this.splitCentre = { x, z };
  }

  /** Draw interior modules only within `radius` of the town-local point (x, z). */
  cullInteriors(x, z, radius) {
    drainJob(this.cullInteriorsJob(x, z, radius));
  }

  *cullInteriorsJob(x, z, radius, budget = null) {
    for (const instances of this.modules) { yield* instances.cullJob(x, z, radius, budget); yield; }
    this.interiorCentre = { x, z };
  }

  *selectDecorationsJob(points, lod, lodSettings, budget = null, isCurrent = () => true) {
    if (!this.decorationModules.length || !points.length) return;
    const settings = this.decorationSettings;
    const local = points.map(point => ({ x: point.x - this.layout.anchor.x, z: point.z - this.layout.anchor.z }));
    if (this.decorationLod === lod && !decorationPointsChanged(this.decorationPoints, local, settings.refreshMeters)) return;
    const result = yield* planTownDecorations(this.decorationModules, local, lod, lodSettings, settings, this.decorationPressured);
    if (!isCurrent()) return;
    // A partly completed selection must be refreshed even if the viewer returns to the old point.
    this.decorationLod = null;
    for (const plan of result.plans) {
      if (!(yield* plan.instances.decorationJob(plan.tiers, budget, isCurrent))) return;
      plan.instances.decorationBaselineTiers = plan.baselineTiers;
      yield;
    }
    if (!isCurrent()) return;
    this.decorationLod = lod;
    this.decorationPoints = local;
    this.decorationPressured = result.pressured;
    this.decorationStats = { requestedTriangles: result.requested.triangles, selectedTriangles: result.selected.triangles,
      requestedDraws: result.requested.draws, selectedDraws: result.selected.draws,
      requestedInstances: result.requestedInstances, protectedInstances: result.protectedInstances,
      simplified: result.simplified, omitted: result.omitted, overflow: Number(result.overflow) };
    PerfCounters.inc('townDecorationSelections');
  }

  instanced(geometry, material, count, glass) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    if (this.directInstanceUploads) mesh.instanceMatrix = new THREE.StorageInstancedBufferAttribute(mesh.instanceMatrix.array, 16);
    // Streamed draw preparation hides what it has not reached and only runs on
    // spare frame time: below its target FPS it hid whole towns. Every module
    // shares one kit material, so its first draw compiles once.
    mesh.userData.skipWarmup = true;
    mesh.castShadow = !glass;
    mesh.receiveShadow = !glass;
    if (glass) mesh.renderOrder = 2;
    return mesh;
  }

  *buildDoorsJob(assets, createMesh) {
    const { doors } = this.layout;
    const near = assets.modules.get(DOOR_MODULE);
    if (!doors.length || !near?.opaque) return;
    const values = new Float32Array(doors.length * 4);
    doors.forEach((door, i) => values.set([...door.hinge, door.yaw], i * 4));
    this.doors = new TownModuleInstances({
      module: DOOR_MODULE,
      values,
      seeds: null,
      near,
      far: simplerFar(near, assets.farModules.get(DOOR_MODULE)),
      farReach: TOWN_LOD_DEFAULTS.propReach,
      createMesh, deferred: true,
    });
    yield* this.adopt(this.doors);
  }

  /** Swing door `index` to `angle` radians (0 = shut, positive opens inward). */
  setDoorAngle(index, angle) {
    this.doors.setYaw(index, this.layout.doors[index].yaw + angle);
  }

  setOrigin(origin) {
    this.group.position.set(this.layout.anchor.x - origin.x, 0, this.layout.anchor.z - origin.z);
    this.group.updateMatrixWorld(true);
  }

  dispose() {
    for (const mesh of this.pendingModule?.meshes ?? []) mesh.dispose?.();
    this.pendingModule = null;
    this.group.removeFromParent();
    for (const child of this.group.children) child.dispose?.();
    this.group.clear();
    for (const material of this.ownedMaterials) material.dispose?.();
    this.ownedMaterials.length = 0;
  }
}
