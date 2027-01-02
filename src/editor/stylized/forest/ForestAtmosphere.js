import { livingAtSlot, sampleLiving, SKY, MOISTURE, DISTURBANCE } from './LivingForest.js';

const clamp = value => Math.max(0, Math.min(1, value));

export class ForestAtmosphere {
  constructor(settings) {
    this.settings = settings;
    this.reset();
  }

  reset() {
    this.haze = this.shafts = this.pollenScale = 1;
    this.pollen = 0;
    this.shade = 0;
    this.time = null;
    this.slot = null;
  }

  update(view, point, eyeY, time, daylight, storm, hidden) {
    if (hidden) {
      this.reset();
      return;
    }
    const { x, z } = point;
    const span = view.chunkWorldSize;
    const cx = Math.floor(x / span), cz = Math.floor(-z / span);
    if (this.slot?.descriptor?.chunkX !== cx || this.slot?.descriptor?.chunkZ !== cz) {
      this.slot = view.slots.find(s => s.descriptor?.chunkX === cx && s.descriptor.chunkZ === cz);
    }
    const tile = livingAtSlot(this.slot);
    const settings = this.settings;
    const cut = this.time === null || time < this.time || Math.hypot(x - this.x, z - this.z) > settings.cutDistance;
    const blend = cut ? 1 : 1 - Math.exp(-(time - this.time) / settings.responseSeconds);
    this.x = x;
    this.z = z;
    this.time = time;
    let gap = 0, shade = 0, damp = 0;
    if (tile && !this.slot.loading) {
      const height = eyeY - view.getCanonicalHeight(x, z);
      const [low, high] = settings.heightFade;
      const influence = Number.isFinite(height) && height >= 0
        ? clamp((high - height) / (high - low)) * (1 - sampleLiving(tile, x, z, DISTURBANCE)) : 0;
      const sky = sampleLiving(tile, x, z, SKY);
      shade = influence * (1 - sky);
      gap = 4 * sky * shade * clamp(daylight) * (1 - clamp(storm));
      damp = shade * sampleLiving(tile, x, z, MOISTURE);
    }
    this.shade += (shade - this.shade) * blend;
    this.haze += (1 + settings.haze * damp * (1 - clamp(storm)) - this.haze) * blend;
    this.shafts += (1 + settings.shafts * gap - this.shafts) * blend;
    this.pollen += (settings.pollen * gap - this.pollen) * blend;
    this.pollenScale += (1 - settings.pollen * shade * shade - this.pollenScale) * blend;
  }
}
