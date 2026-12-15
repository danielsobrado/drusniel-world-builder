import { interiorContains } from './TownLayout.js';
import { TownLampPool } from './TownLampPool.js';

/**
 * What changes when you step indoors.
 *
 * Inside a building the god rays switch to the volumetric technique, which ray
 * marches the sun's shadow map: walls and roofs cast it, the translucent panes
 * do not, so shafts of light fall through the windows into the room. Leaving
 * restores whatever the player had. A small pool of warm point lights follows
 * the lanterns and hearths nearest the walker.
 */
export class TownInteriorAtmosphere {
  constructor({ scene, godRays, streamer, floatingOrigin }) {
    this.godRays = godRays;
    this.streamer = streamer;
    this.floatingOrigin = floatingOrigin;
    this.inside = null;
    this.saved = null;
    this.lamps = new TownLampPool(scene);
  }

  findInterior(position) {
    for (const town of this.streamer.towns.values()) {
      for (const interior of town.layout.interiors) {
        if (interiorContains(interior, town.layout.anchor, position.x, position.y, position.z)) {
          return interior;
        }
      }
    }
    return null;
  }

  update(position, dusk, delta) {
    const interior = position ? this.findInterior(position) : null;
    if (Boolean(interior) !== Boolean(this.inside)) this.setIndoors(Boolean(interior));
    this.inside = interior;
    this.lamps.update(this.streamer.towns.values(), position, interior?.id, this.floatingOrigin.getState(), dusk, delta);
  }

  setIndoors(indoors) {
    if (!this.godRays?.setSettings) return;
    if (indoors) {
      const { enabled, technique } = this.godRays.getSettings();
      this.saved = { enabled, technique };
      this.godRays.setSettings({ enabled: true, technique: 'volumetric' });
    } else if (this.saved) {
      this.godRays.setSettings(this.saved);
      this.saved = null;
    }
  }

  dispose() {
    if (this.inside) this.setIndoors(false);
    this.lamps.dispose();
  }
}
