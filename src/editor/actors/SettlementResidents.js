import { ResidentAssets } from './ResidentAssets.js';
import { NpcSystem } from './NpcSystem.js';
import { ambush } from './ambush.js';
import { banditBand } from './BanditBand.js';
import { residentManifest, nearbySettlements } from './ResidentManifest.js';
import { resolvePlaceIdentity } from '../../worldIdentity/PlaceIdentityResolver.js';
import { WorldSimRoster } from './WorldSimRoster.js';
import { MadePeople } from '../people/made/MadePeople.js';
import { townOfLair } from '../world/settlements/SettlementLairs.js';
import { rectContains } from '../world/settlements/SettlementGeometry.js';
import { terraceFooting } from '../world/settlements/SettlementTerraces.js';
import { pavingLiftAt } from '../world/settlements/paving/PavingLift.js';
import { gatheringSpots } from '../world/settlements/SettlementGathering.js';
import { settlementPreparationFor } from '../world/settlements/SettlementPreparation.js';
import { SettlementSamplingPreparation } from '../world/settlements/SettlementSamplingPreparation.js';

/**
 * Residents project existing burg populations, without authoring entities: cosmetic ones,
 * or the World Simulator's named people where its export covers the settlement.
 */
export class SettlementResidents {
  constructor({ scene, terrainView, roster, settings, baseUrl, loader = null, onInstalled, populationProvider = null,
    worldSim = null, people = null, standIns = null, combat = null, simulator = null, libraryPeople = null, bodies = null }) {
    Object.assign(this, { terrainView, settings, populationProvider, standIns });
    this.people = people ?? (worldSim ? new WorldSimRoster({ baseUrl, settings: worldSim, live: simulator }) : null);
    const assets = new ResidentAssets({ renderer: terrainView.renderer, roster, baseUrl, loader });
    const install = root => {
      terrainView.settlementView?.playableRooms?.atlas?.transport?.bindActors(root);
      onInstalled?.(root);
    };
    this.made = libraryPeople?.enabled && standIns ? new MadePeople({ settings: libraryPeople, wardrobe: standIns.wardrobe, renderer: terrainView.renderer, onInstalled: install, shop: bodies,
      heightAt: (x, z) => {
        const point = terrainView.floatingOrigin.toCanonical(x, z);
        return this.footing(point.x, point.z) ?? terrainView.getCanonicalHeight(point.x, point.z);
      } }) : null;
    this.npcs = new NpcSystem({ scene, terrainView, assets, people: standIns, made: this.made, onInstalled: install, combat,
      canStand: (x, z) => this.canStand(x, z), footing: (x, z) => this.footing(x, z) });
    this.manifests = new Map(); this.generator = null; this.nextRefresh = 0;
    this.sampling = new SettlementSamplingPreparation(terrainView.worldStore);
  }
  canStand(x, z) {
    const field = this.generator?.ensureSettlementField?.();
    if (!field) return true;
    if (this.terraceFooting(x, z) === false) return false;
    const cellX = x / field.tileSize, cellZ = -z / field.tileSize;
    for (const candidate of field.candidates(cellX, cellZ)) {
      const entry = field.ensurePlan(candidate), [localX, localZ] = field.local(entry, cellX, cellZ);
      for (const item of entry.index.grid.near(localX, localZ, 0)) {
        if (!item.street && rectContains(item.box, localX, localZ, 0.5)) return false;
      }
    }
    return true;
  }
  /** What the masonry of a terraced square gives to stand on here (see SettlementTerraces); null off it, or before its town is planned. */
  terraceFooting(x, z) {
    const field = this.generator?.ensureSettlementField?.();
    if (!field) return null;
    const cellX = x / field.tileSize, cellZ = -z / field.tileSize;
    for (const entry of field.candidates(cellX, cellZ)) {
      if (!entry.index) continue;
      for (const { terrace } of entry.index.squares) {
        const footing = terrace ? terraceFooting(terrace, ...field.local(entry, cellX, cellZ)) : null;
        if (footing !== null) return footing;
      }
    }
    return null;
  }
  /** Height of what a town has laid here to stand on, masonry before paving; null on bare ground. */
  footing(x, z) {
    const stone = this.terraceFooting(x, z);
    if (stone !== null) return stone || null;
    const lift = this.pavingLift(x, z);
    return lift > 0 ? this.terrainView.getCanonicalHeight(x, z) + lift : null;
  }
  pavingLift(x, z) {
    const field = this.generator?.ensureSettlementField?.();
    if (!field) return 0;
    const cellX = x / field.tileSize, cellZ = -z / field.tileSize;
    return field.candidates(cellX, cellZ).reduce((lift, entry) => (
      entry.plan ? Math.max(lift, pavingLiftAt(entry.plan, ...field.local(entry, cellX, cellZ))) : lift), 0);
  }
  refresh(focus) {
    const field = this.generator?.ensureSettlementField?.();
    const records = [], currentKeys = new Set(), nearby = new Set();
    for (const settlement of nearbySettlements(field, focus, this.settings.radiusMeters)) {
      // The outlaws of a camp are people of the town in whose country it lies.
      const camp = settlement.outpost === 'camp', home = camp ? townOfLair(settlement) : settlement.id;
      nearby.add(home);
      const generated = this.made?.covers(settlement) ?? false;
      // Its people come a moment later rather than as stand-ins first.
      if (generated && !this.made.ready()) continue;
      const named = this.people?.settlement(home) ?? null;
      const population = (camp ? null : named?.population) ?? this.populationProvider?.(settlement.id) ?? settlement.population;
      const key = `${settlement.id}:${population}:${named?.stateChecksum ?? 'cosmetic'}`;
      if (!this.manifests.has(key)) {
        const entry = field.findById?.(settlement.id) ?? field.entries.find(candidate => candidate.settlement === settlement);
        const plan = entry ? field.ensurePlan(entry).plan : null;
        const spots = plan ? gatheringSpots(settlement, plan, field.tileSize) : null;
        let manifest = camp
          ? banditBand(settlement, { tileSize: this.terrainView.worldStore.tileSize, worldSeed: this.generator.worldSeed ?? this.generator.seed ?? 1, spots, named, wardrobe: this.standIns?.wardrobe ?? null })
          : residentManifest(settlement, { tileSize: this.terrainView.worldStore.tileSize,
          worldSeed: this.generator.worldSeed ?? this.generator.seed ?? 1, settings: this.settings, population, spots, named,
          wardens: plan?.profile.wardens ?? null, wardrobe: this.standIns?.wardrobe ?? null, standInsOnly: generated });
        const { loreRealm: culture } = resolvePlaceIdentity(settlement);
        if (generated) manifest = this.made.cast(manifest, { key, culture });
        if (!camp) {
          const avengers = ambush(settlement, { named, wardrobe: this.standIns?.wardrobe ?? null, reach: (entry?.reachCells ?? 0) * field.tileSize,
            centre: { x: settlement.cellX * field.tileSize, z: -settlement.cellZ * field.tileSize }, standsOn: (x, z) => this.npcs.standsOn(x, z) });
          // Apart from the town, whose bodies they would take.
          manifest.unshift(...(generated ? this.made.cast(avengers, { key: `${key}:ambush`, culture }) : avengers));
        }
        for (const record of manifest) {
          // The middle of a camp is its fire: whoever has no room is not there.
          if (this.canStand(record.x, record.z) || record.hostile) continue;
          record.x = (settlement.cellX + 0.5) * field.tileSize;
          record.z = -(settlement.cellZ + 0.5) * field.tileSize;
          if (record.route) record.route[0] = { x: record.x, z: record.z };
        }
        this.manifests.set(key, manifest.filter((record) => !record.hostile || this.canStand(record.x, record.z)));
      }
      currentKeys.add(key);
      records.push(...this.manifests.get(key).filter(record => Math.hypot(record.x - focus.x, record.z - focus.z) <= this.settings.radiusMeters));
      if (records.length >= this.settings.maxResidents) break;
    }
    // The cache follows residency too; travelling the whole world cannot grow it.
    for (const key of this.manifests.keys()) if (!currentKeys.has(key)) this.manifests.delete(key);
    this.people?.retain(nearby);
    this.npcs.setManifest(records.slice(0, this.settings.maxResidents));
  }
  prepareSampling(focus, shouldYield) {
    const generator = this.terrainView.worldStore.generator;
    if (!this.settings.enabled) return;
    if (this.terrainView.worldStore.chunkWorker) {
      const field = settlementPreparationFor(this.terrainView.worldStore).field(generator);
      if (!field) return;
      const tileSize = field.tileSize, radius = this.settings.radiusMeters / tileSize;
      const x = focus.x / tileSize, z = -focus.z / tileSize, wander = this.settings.wanderRadius / tileSize;
      const bounds = { minX: x - radius, maxX: x + radius, minZ: z - radius, maxZ: z + radius };
      for (const { entry } of field.entriesNear(x, z, radius)) {
        const reach = entry.reachCells + wander;
        bounds.minX = Math.min(bounds.minX, entry.settlement.cellX - reach);
        bounds.maxX = Math.max(bounds.maxX, entry.settlement.cellX + reach);
        bounds.minZ = Math.min(bounds.minZ, entry.settlement.cellZ - reach);
        bounds.maxZ = Math.max(bounds.maxZ, entry.settlement.cellZ + reach);
      }
      // Pending model loads and rebases may still place the previous manifest.
      for (const record of this.npcs.desired.values()) {
        const cellX = record.x / tileSize, cellZ = -record.z / tileSize, reach = record.wander / tileSize;
        bounds.minX = Math.min(bounds.minX, cellX - reach); bounds.maxX = Math.max(bounds.maxX, cellX + reach);
        bounds.minZ = Math.min(bounds.minZ, cellZ - reach); bounds.maxZ = Math.max(bounds.maxZ, cellZ + reach);
      }
      const size = this.terrainView.worldStore.chunkSize;
      bounds.minX = Math.floor(bounds.minX / size) * size; bounds.maxX = Math.ceil(bounds.maxX / size) * size;
      bounds.minZ = Math.floor(bounds.minZ / size) * size; bounds.maxZ = Math.ceil(bounds.maxZ / size) * size;
      if (!this.sampling.prepare(bounds, shouldYield)) return false;
    }
    return true;
  }
  /** `ready` afterwards tells whether the towns about are planned, so that `canStand` may be asked. */
  update(dt, camera, focus, timestamp, budget = null, stranger = null) {
    this.ready = false;
    if (!this.settings.enabled) return;
    const generator = this.terrainView.worldStore.generator;
    if (this.generator !== generator) { this.generator = generator; this.npcs.clear(); this.manifests.clear(); this.nextRefresh = 0; }
    const prepare = () => this.prepareSampling(focus, budget?.shouldYield);
    if (!(budget?.runner ?? (run => run()))(prepare)) return;
    this.ready = true;
    if (timestamp >= this.nextRefresh) { this.nextRefresh = timestamp + this.settings.refreshSeconds * 1000; this.refresh(focus); }
    this.npcs.update(dt, camera, stranger);
  }
  shiftWorld() { this.npcs.shiftWorld(); }
  dispose() { this.sampling.dispose(); this.manifests.clear(); this.npcs.dispose(); }
}
