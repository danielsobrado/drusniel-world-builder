import { MOOD } from '../creatures/instinct.js';
import { PLAYER_MODE_WALK } from '../player/playerConstants.js';
import { SettlementResidents } from '../actors/SettlementResidents.js';
import { ResidentNameplate } from '../actors/ResidentNameplate.js';
import { WildlifeSystem } from '../creatures/WildlifeSystem.js';
import { SerpentSystem } from '../wildlife/SerpentSystem.js';
import { MobileControls } from '../player/MobileControls.js';
import { usesMobileProfile } from './MobileProfile.js';
import { ScenicTour } from './ScenicTour.js';
import { pressGrassUnderCreatures } from './creatureGrassPress.js';
import { PerfCounters } from '../performance/qa/PerfCounters.js';

/** Owns the transplanted exploration systems and their viewport UI. */
export class ExplorationRuntime {
  constructor({ config, terrainView, viewModeController, container, sceneLoader = null, onInstalled, invalidateHistory, grass = () => null,
    hud = null, standIns = null, bodies = null, wildlife = null, combat = null, simulator = null, met = undefined, onSleep = null, isNight = () => false }) {
    // `grass()` is the meadow field, read each frame: it is rebuilt with the world.
    Object.assign(this, { config, terrainView, viewModeController, grass, hud, combat, onSleep });
    this.lastTimestamp = null; this.mobile = null; this.nextTargetCheckAt = 0;
    this.residents = new SettlementResidents({ scene: terrainView.scene, terrainView,
      roster: config.character.roster, settings: config.exploration.residents,
      baseUrl: import.meta.env.BASE_URL, loader: sceneLoader, onInstalled, standIns, combat, simulator, libraryPeople: config.exploration.libraryPeople, bodies,
      worldSim: config.exploration.worldSim.enabled ? config.exploration.worldSim : null });
    // Named people get a nameplate in the walking HUD when the player stands beside them.
    this.nameplate = hud && config.exploration.worldSim.enabled
      ? new ResidentNameplate({ parent: hud.element, settings: config.exploration.worldSim, memory: met }) : null;
    this.serpents = new SerpentSystem({ scene: terrainView.scene, terrainView, settings: config.exploration.serpents, onInstalled });
    // Herds, beasts in their caves and town animals (config/wildlife.yaml).
    this.wildlife = wildlife?.enabled ? new WildlifeSystem({ scene: terrainView.scene, terrainView, config: wildlife, onInstalled, combat,
      canStand: (x, z) => this.residents.canStand(x, z) }) : null;
    if (combat) {
      const { sight, eyes } = combat.config.evidence;
      combat.foes = () => this.foes();
      combat.witnesses = (slain) => this.residents.npcs.witnesses(slain, isNight() ? sight.night : sight.day, eyes);
    }
    this.tour = new ScenicTour({
      terrainView,
      viewModeController,
      settings: config.exploration.tour,
      container,
      invalidateHistory,
      onTourStateChange: (active) => this.hud?.setScenicTour?.(active),
    });
    viewModeController.onBeforeModeChange = () => this.tour.stop();
    this.container = container;
    this.onResize = () => this.syncMobile(); window.addEventListener('resize', this.onResize); this.syncMobile();
  }
  syncMobile() {
    const enabled = usesMobileProfile(this.config.exploration.mobile);
    const player = this.viewModeController.playerController;
    if (enabled && !this.mobile) {
      this.mobile = new MobileControls({ container: this.container, lookSensitivity: this.config.exploration.mobile.lookSensitivity,
        onMove: (x, z) => player.setMobileInput({ right: x, forward: -z }),
        onLook: (yaw, pitch) => player.lookMobile(yaw, pitch),
        onSprint: running => player.setMobileInput({ running }),
        onAscend: ascend => player.setMobileInput({ ascend }), onDescend: descend => player.setMobileInput({ descend }),
        onSleep: this.onSleep,
        onRecenter: () => player.cameraFollow.recenter(player.cameraFollow.headingYaw ?? player.yaw) });
    } else if (!enabled && this.mobile) { this.mobile.destroy(); this.mobile = null; player.resetInput(); }
    player.setMobileInput({ enabled }); this.syncMobileVisibility();
  }
  syncMobileVisibility() {
    const view = this.viewModeController;
    this.mobile?.setVisible(view.mode === PLAYER_MODE_WALK && !view.paused && !view.playerController.uiBlocked && !this.tour.active);
  }
  beforeMovement(timestamp) {
    this.deltaSeconds = this.lastTimestamp === null ? 0 : Math.min(0.1, Math.max(0, (timestamp - this.lastTimestamp) / 1000));
    this.lastTimestamp = timestamp; this.tour.update(this.deltaSeconds); this.syncMobileVisibility();
  }
  update(timestamp, focus, playerBody, budget = null) {
    const camera = this.viewModeController.camera;
    // Nobody is afraid of a camera.
    const stranger = playerBody ? { x: focus.x, y: playerBody.y, z: focus.z } : null;
    this.residents.update(this.deltaSeconds, camera, focus, timestamp, budget, stranger);
    if (this.residents.ready) this.wildlife?.update(this.deltaSeconds, focus, stranger, timestamp);
    this.nameplate?.update(this.residents.npcs.entries.values(), focus);
    this.serpents.update(this.deltaSeconds, camera, focus, playerBody, timestamp);
    if (playerBody) this.combat?.update(this.deltaSeconds);
    if (this.hud && timestamp >= this.nextTargetCheckAt) {
      this.nextTargetCheckAt = timestamp + 120;
      let targeted = false;
      for (const pos of this.hostiles()) {
        const dx = pos.x - camera.position.x;
        const dz = pos.z - camera.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.5 && dist <= 26) {
          const yaw = this.viewModeController.getHeading();
          const fx = -Math.sin(yaw);
          const fz = -Math.cos(yaw);
          const dot = (dx * fx + dz * fz) / dist;
          if (dot > 0.94) { targeted = true; break; }
        }
      }
      this.hud.setTargetingHostile?.(targeted);
    }
    const grass = this.grass();
    PerfCounters.set('creatureGrassPresses', grass ? pressGrassUnderCreatures({
      press: (x, z, radius) => grass.pressBody(x, z, radius), playerBody, reach: grass.pressReach,
      walkers: [...this.residents.npcs.entries.values(), ...(this.wildlife?.animals.values() ?? [])],
      serpents: Array.from(this.serpents.entries.values(), entry => entry.serpent),
    }) : 0);
  }
  /** Whether somebody who means the player harm is within so many metres of them. */
  inDanger({ x, z }, metres) {
    for (const position of this.hostiles()) if (Math.hypot(position.x - x, position.z - z) < metres) return true;
    return false;
  }
  /** Whether somebody within so many metres is after the player, or has just been hit. */
  embattled({ x, z }, metres) {
    for (const { mood, vigour, position } of this.foes()) {
      if (vigour.slain || !(mood === MOOD.chase || mood === MOOD.menace || vigour.provoked > 0)) continue;
      if (Math.hypot(position.x - x, position.z - z) < metres) return true;
    }
    return false;
  }
  /** Where all those are that mean the player harm, in render space. */
  * hostiles() {
    for (const entry of this.serpents.entries.values()) {
      const position = entry.serpent?.position ?? entry.root?.position;
      if (position) yield position;
    }
    for (const { record, root, vigour } of this.residents.npcs.entries.values()) if (record.hostile && !vigour?.slain) yield root.position;
    if (this.wildlife) yield* this.wildlife.hostiles();
  }
  /** Everybody who can be hurt. */
  * foes() {
    yield* this.residents.npcs.foes();
    if (this.wildlife) yield* this.wildlife.foes();
  }
  shiftWorld(x, z) { this.combat?.shiftWorld(x, z); this.residents.shiftWorld(); this.serpents.shiftWorld(); this.tour.shiftWorld(x, z); }
  dispose() {
    window.removeEventListener('resize', this.onResize); this.mobile?.destroy(); this.mobile = null; this.nameplate?.dispose();
    this.viewModeController.playerController.setMobileInput({ enabled: false });
    this.tour.dispose(); this.residents.dispose(); this.serpents.dispose(); this.wildlife?.dispose();
    this.viewModeController.onBeforeModeChange = null;
  }
}
