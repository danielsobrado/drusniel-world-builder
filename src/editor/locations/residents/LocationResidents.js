import * as THREE from 'three/webgpu';
import { Crowd } from '../../people/Crowd.js';
import { figuresFrom } from '../../people/figureGeometry.js';
import { personPose } from '../../people/personPose.js';
import { readDay } from '../gen/DayBake.js';
import { bakeLighting, SHADE_SIZE } from '../gen/LightBake.js';
import { finishLocationSteps } from '../gen/LocationWorkSteps.js';
import { LibraryFigures } from './LibraryFigures.js';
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

/**
 * The people one sees in a location: their routines, drawn in the light of the place by a `Crowd` of stand-ins, or by the people
 * library where it is asked for (`embody`) and knows their race.
 */
export class LocationResidents {
  #light;
  #bodies = null;
  #asked = 0;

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
    this.group = new THREE.Group();
    this.group.add(this.crowd.group);
    /** Those the library draws. */
    this.figures = null;
    this.disposed = false;
    this.drawn = this.routines.people.map((person) => ({ person, figure: this.crowd.add(wardrobe.look(person.record)) }));
    if (named) this.name(named);
    this.#write([]);
  }

  /** Gives the nameless the names, races and trades of a town's simulated people; again when those have changed. */
  name(document) {
    const { slots, rules, wardrobe, places: before } = this, { people, places } = namedPlace({ slots, document, rules, wardrobe, before });
    Object.assign(this, { named: document, places });
    let changed = false;
    this.drawn.forEach((entry, index) => {
      const known = entry.person.record;
      entry.person.record = people[index];
      if (known.seed === people[index].seed && known.trade === people[index].trade && known.race === people[index].race) return;
      changed = true;
      if (entry.body) return;
      this.crowd.remove(entry.figure);
      entry.figure = this.crowd.add(wardrobe.look(people[index]));
    });
    if (changed && this.#bodies) void this.embody(this.#bodies);
  }

  /**
   * Has the people library draw whom it can. Until it is ready, and where it fails, everybody stays as they are.
   * @param {import('../../people/made/BodyShop.js').BodyShop} bodies
   */
  async embody(bodies) {
    this.#bodies = bodies;
    const asked = this.#asked += 1;
    try {
      await bodies.opened();
      if (this.disposed || asked !== this.#asked) return;
      // Whoever has no name is told apart by their seed.
      const records = bodies.cast(this.drawn.map(({ person: { record } }) => ({ ...record, id: record.id ?? `nameless:${record.seed}` })), { key: 'place', culture: this.rules.realm });
      const plan = records.find(({ made }) => made)?.made.plan, figures = plan ? await LibraryFigures.create(bodies, plan) : null;
      if (this.disposed || asked !== this.#asked) figures?.dispose();
      else this.#swap(figures, records);
    } catch (error) {
      if (!this.disposed) console.warn('The people of this place could not be built; those there stay.', error);
    }
  }

  #swap(figures, records) {
    this.drawn.forEach((entry, index) => {
      if (entry.figure) this.crowd.remove(entry.figure);
      entry.body = records[index].made ? figures.add(records[index]) : null;
      entry.figure = entry.body ? null : this.crowd.add(this.wardrobe.look(entry.person.record));
    });
    this.figures?.dispose();
    this.figures = figures;
    if (!figures) return;
    this.group.add(figures.group);
    figures.reveal();
  }

  /** Who can be spoken to by name: everybody in sight who has one. */
  get met() {
    return this.routines.people.filter(({ record, shown }) => record.person && shown === 1);
  }

  /**
   * @param {number} seconds since the last call
   * @param {number} hour
   * @param {number[]} suns how much each baked sun counts (LocationDaylight); none where the hour does not matter
   * @param {?THREE.Camera} camera from where people of the library are seen
   */
  update(seconds, hour, suns = [], camera = null) {
    const step = Math.min(MAX_STEP, seconds);
    this.seconds += step;
    this.routines.update(step, hour);
    this.#write(suns);
    if (camera) this.figures?.update(this.drawn.flatMap(({ body }) => body ?? []), step, camera);
  }

  /** The light where somebody is, between two points of the ways. */
  #lightOn({ here, next, share }, suns) {
    const a = this.#light[here], b = this.#light[next], between = (x, y) => x + (y - x) * share;
    return {
      lamps: a.lamps.map((lamp, channel) => between(lamp, b.lamps[channel])), sun: suns.reduce((sum, weight, index) => sum + weight * between(a.suns[index], b.suns[index]), 0),
      sky: between(a.sky, b.sky), toward: a.toward.map((way, axis) => between(way, b.toward[axis])),
    };
  }

  #write(suns) {
    for (const { person, figure, body } of this.drawn) {
      const light = this.#lightOn(person, suns);
      if (body) { this.figures.write(body, person, light); continue; }
      const { height, gesture } = figure.look, { rise, limbs } = personPose({ ...person, gesture, seconds: this.seconds + person.late * 7 });
      this.crowd.write(figure, [person.x, person.y + rise * height, person.z, person.yaw], [...limbs, person.shown], [...light.lamps, light.sun]);
      this.crowd.writeSpare(figure, light.sky, ...light.toward);
    }
  }

  dispose() {
    this.disposed = true;
    this.figures?.dispose();
    this.crowd.dispose();
  }
}
