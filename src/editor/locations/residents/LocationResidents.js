import { Crowd } from '../../people/Crowd.js';
import { figuresFrom } from '../../people/figureGeometry.js';
import { personPose } from '../../people/personPose.js';
import { readDay } from '../gen/DayBake.js';
import { bakeLighting, SHADE_SIZE } from '../gen/LightBake.js';
import { finishLocationSteps } from '../gen/LocationWorkSteps.js';
import { createResidentMaterial, createResidentShadowMaterial } from './residentMaterials.js';
import { namedPlace } from './namedPlace.js';
import { ResidentRoutines } from './ResidentRoutines.js';

/** Light is read at the chest. */
const CHEST = 1;
const MAX_STEP = 0.25;
const DARK = Object.freeze({ suns: [], sky: 0 });

/** What light falls on a walker at each point of the ways. */
function lightWays({ points }, { grid, lights, dayBake }, { absorption, bakeGain = 1 }) {
  const positions = new Float32Array(points.flatMap(({ x, y, z }) => [x, y + CHEST, z])), normals = new Float32Array(points.flatMap(() => [0, 1, 0]));
  const { light, dir, shade } = bakeLighting({ grid, positions, normals, lights, iceAt: () => 0, wrapAt: () => 1, absorption });
  const day = dayBake ? finishLocationSteps(dayBake.vertices(positions, normals, { array: shade, size: SHADE_SIZE })) : null;
  return points.map((_, index) => ({ lamps: Array.from(light.subarray(index * 3, index * 3 + 3), (value) => value * bakeGain), toward: [dir[index * 3], dir[index * 3 + 2]], ...(day ? readDay(day, index) : DARK) }));
}

/** The people one sees in a location: their routines, drawn by a `Crowd` in the light of the place. */
export class LocationResidents {
  #light;

  /**
   * @param {object} options
   * @param {import('../LocationBuilder.js').LocationBuilder} options.builder built, with its `residents`
   * @param {object} options.lighting the site's profile
   * @param {{ parts: object, wardrobe: import('../../people/Wardrobe.js').Wardrobe }} options.people from `PeopleLibrary`
   * @param {number} options.hour
   * @param {{ realm: string, people: string }} options.rules `people` of the archetype
   * @param {?object} [options.named] the World Simulator's people of the town this place belongs to
   */
  constructor({ builder, lighting, people: { parts, wardrobe }, hour, rules, named = null }) {
    const { walks, people } = builder.residents;
    Object.assign(this, { slots: people, rules, wardrobe, named: null, places: new Map() });
    this.routines = new ResidentRoutines({ walks, people, hour });
    this.#light = lightWays(walks, builder, lighting);
    this.seconds = 0;
    this.crowd = new Crowd({ geometryOf: figuresFrom(parts), material: createResidentMaterial(), ground: createResidentShadowMaterial() });
    this.group = this.crowd.group;
    this.drawn = this.routines.people.map((person) => ({ person, figure: this.crowd.add(wardrobe.look(person.record)) }));
    if (named) this.name(named);
    this.#write([]);
  }

  /** Gives the nameless the names, races and trades of a town's simulated people; again when those have changed. */
  name(document) {
    const { slots, rules, wardrobe, places: before } = this, { people, places } = namedPlace({ slots, document, rules, wardrobe, before });
    Object.assign(this, { named: document, places });
    this.drawn.forEach((entry, index) => {
      const known = entry.person.record;
      entry.person.record = people[index];
      if (known.seed === people[index].seed && known.trade === people[index].trade && known.race === people[index].race) return;
      this.crowd.remove(entry.figure);
      entry.figure = this.crowd.add(wardrobe.look(people[index]));
    });
  }

  /** Who can be spoken to by name: everybody in sight who has one. */
  get met() {
    return this.routines.people.filter(({ record, shown }) => record.person && shown === 1);
  }

  /**
   * @param {number} seconds since the last call
   * @param {number} hour
   * @param {number[]} suns how much each baked sun counts (LocationDaylight); none where the hour does not matter
   */
  update(seconds, hour, suns = []) {
    const step = Math.min(MAX_STEP, seconds);
    this.seconds += step;
    this.routines.update(step, hour);
    this.#write(suns);
  }

  #write(suns) {
    for (const { person, figure } of this.drawn) {
      const { height, gesture } = figure.look, { rise, limbs } = personPose({ ...person, gesture, seconds: this.seconds + person.late * 7 });
      const a = this.#light[person.here], b = this.#light[person.next], between = (x, y) => x + (y - x) * person.share;
      const sun = suns.reduce((sum, share, index) => sum + share * between(a.suns[index], b.suns[index]), 0);
      this.crowd.write(figure, [person.x, person.y + rise * height, person.z, person.yaw], [...limbs, person.shown],
        [...a.lamps.map((lamp, channel) => between(lamp, b.lamps[channel])), sun]);
      this.crowd.writeSpare(figure, between(a.sky, b.sky), between(a.toward[0], b.toward[0]), between(a.toward[1], b.toward[1]));
    }
  }

  dispose() {
    this.crowd.dispose();
  }
}
