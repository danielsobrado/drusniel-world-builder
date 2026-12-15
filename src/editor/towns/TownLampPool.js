import { Color, PointLight } from 'three/webgpu';
import { getSettlementVisualQualityConfig } from '../../config/SettlementVisualQualityConfig.js';

const COUNT = 4;
const RANGE_SQUARED = 28 ** 2;
const HEARTH_ENERGY = 80;
const WARM = new Color(1, 0.66, 0.36);
const RETAIN = 0.8;
const RELEASE = 0.01;
const isRetained = slot => slot.source && slot.retained;
const hasSource = pick => pick.source;

/** Crossfade within a fixed light count, reserving a handoff when every lamp is leaving. */
export class TownLampPool {
  constructor(scene) {
    this.slots = Array.from({ length: COUNT }, () => {
      const light = new PointLight(WARM, 0, 9, 2);
      scene.add(light);
      return { light, source: null, retained: false, x: 0, z: 0 };
    });
    this.selected = Array.from({ length: COUNT }, () => ({ source: null, cost: Infinity, x: 0, z: 0 }));
  }

  select(towns, position, interiorId) {
    for (const pick of this.selected) {
      pick.source = null;
      pick.cost = Infinity;
    }
    if (!position) return;
    for (const { layout } of towns) {
      for (const source of layout.lights) {
        if (source.interiorId && source.interiorId !== interiorId) continue;
        if (interiorId && !source.interiorId) continue;
        const x = layout.anchor.x + source.position[0], z = layout.anchor.z + source.position[2];
        let cost = (x - position.x) ** 2 + (source.position[1] - position.y) ** 2 + (z - position.z) ** 2;
        if (cost >= RANGE_SQUARED) continue;
        let worst = this.selected[0];
        for (let i = 0; i < COUNT; i++) {
          if (this.slots[i].source === source) cost *= RETAIN;
          if (this.selected[i].cost > worst.cost) worst = this.selected[i];
        }
        if (cost >= worst.cost) continue;
        worst.source = source;
        worst.cost = cost;
        worst.x = x;
        worst.z = z;
      }
    }
  }

  update(towns, position, interiorId, origin, dusk, delta) {
    this.select(towns, position, interiorId);
    const settings = getSettlementVisualQualityConfig().lighting;
    const ease = 1 - Math.exp(-Math.max(0, delta) / settings.lampFadeSeconds);
    let weakest = null;
    let weakestEnergy = Infinity;
    let active = 0;
    for (const slot of this.slots) {
      if (!slot.source) continue;
      let retained = false;
      for (const pick of this.selected) {
        if (pick.source !== slot.source) continue;
        pick.source = null;
        retained = true;
        break;
      }
      if (!retained) {
        slot.light.intensity *= position ? 1 - ease : 0;
        if (slot.light.intensity < RELEASE) {
          slot.source = null;
          slot.light.intensity = 0;
        } else {
          const distanceSq = (slot.x - position.x) ** 2 + (slot.z - position.z) ** 2
            + (slot.source.position[1] - position.y) ** 2;
          const energy = slot.light.intensity / Math.max(distanceSq, 1);
          if (energy < weakestEnergy) {
            weakestEnergy = energy;
            weakest = slot;
          }
        }
      }
      if (slot.source) active++;
      slot.retained = retained;
    }
    // At a doorway keep the strongest old pools fading while the nearest new one starts now.
    if (active === COUNT && weakest && !this.slots.some(isRetained) && this.selected.some(hasSource)) {
      weakest.source = null;
      weakest.light.intensity = 0;
    }
    for (const slot of this.slots) {
      if (!slot.source) {
        let best = null;
        for (const pick of this.selected) {
          if (pick.source && (!best || pick.cost < best.cost)) best = pick;
        }
        if (!best) continue;
        slot.source = best.source;
        slot.x = best.x;
        slot.z = best.z;
        slot.retained = true;
        best.source = null;
      }
      const { source, light } = slot;
      light.position.set(slot.x - origin.x, source.position[1], slot.z - origin.z);
      if (!slot.retained) continue;
      const hearth = source.energy >= HEARTH_ENERGY;
      light.distance = hearth ? 10 : 7;
      const target = (hearth ? 6 : 3) * (source.interiorId ? 1 : dusk);
      light.intensity += (target - light.intensity) * ease;
    }
  }

  dispose() {
    for (const slot of this.slots) slot.light.removeFromParent();
  }
}
