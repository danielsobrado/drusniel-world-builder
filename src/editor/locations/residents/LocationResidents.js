import * as THREE from 'three/webgpu';
import { readDay } from '../gen/DayBake.js';
import { bakeLighting, SHADE_SIZE } from '../gen/LightBake.js';
import { finishLocationSteps } from '../gen/LocationWorkSteps.js';
import { LibraryFigures } from './LibraryFigures.js';
import { namedPlace } from './namedPlace.js';
import { ResidentRoutines } from './ResidentRoutines.js';

/** Light is read at the chest. */
const CHEST = 1;
const MAX_STEP = 0.25;
const DARK = Object.freeze({ suns: [], sky: 0 });

/** Which way the light comes from along x and z, for a way as long as 1 whose height is then known. */
function lean(dir, at) {
  const length = Math.hypot(dir[at], Math.max(0, dir[at + 1]), dir[at + 2]) || 1;
  return [dir[at] / length, dir[at + 2] / length];
}

/** What light falls on a walker at each point of the ways. */
function lightWays({ points }, { grid, lights, dayBake }, { absorption, bakeGain = 1 }) {
  const positions = new Float32Array(points.flatMap(({ x, y, z }) => [x, y + CHEST, z])), normals = new Float32Array(points.flatMap(() => [0, 1, 0]));
  const { light, dir, shade } = bakeLighting({ grid, positions, normals, lights, iceAt: () => 0, wrapAt: () => 1, absorption });
  const day = dayBake ? finishLocationSteps(dayBake.vertices(positions, normals, { array: shade, size: SHADE_SIZE })) : null;
  return points.map((_, index) => ({ lamps: Array.from(light.subarray(index * 3, index * 3 + 3), (value) => value * bakeGain), toward: lean(dir, index * 3), ...(day ? readDay(day, index) : DARK) }));
}

/** The people one sees in a location: their routines, drawn in the light of the place by the people library once `embody` is done. */
export class LocationResidents {
  #light;
  #asked = 0;

  /**
   * @param {object} options
   * @param {import('../LocationBuilder.js').LocationBuilder} options.builder built, with its `residents`
   * @param {object} options.lighting the site's profile
   * @param {import('../../people/made/BodyShop.js').BodyShop} options.bodies
   * @param {number} options.hour
   * @param {{ realm: string, people: string }} options.rules `people` of the archetype
   * @param {?object} [options.named] the World Simulator's people of the town this place belongs to
   */
  constructor({ builder, lighting, bodies, hour, rules, named = null }) {
    const { walks, people } = builder.residents;
    Object.assign(this, { slots: people, rules, bodies, named: null, places: new Map() });
    this.routines = new ResidentRoutines({ walks, people, hour });
    this.#light = lightWays(walks, builder, lighting);
    this.group = new THREE.Group();
    /** Null until they have bodies. */
    this.figures = null;
    this.disposed = false;
    this.drawn = this.routines.people.map((person) => ({ person, body: null }));
    if (named) this.name(named);
  }

  /** Gives the nameless the names, races and trades of a town's simulated people; again when those have changed. */
  name(document) {
    const { slots, rules, bodies, places: before } = this, { people, places } = namedPlace({ slots, document, rules, wardrobe: bodies.wardrobe, before });
    Object.assign(this, { named: document, places });
    let changed = false;
    this.drawn.forEach((entry, index) => {
      const known = entry.person.record;
      entry.person.record = people[index];
      changed ||= known.seed !== people[index].seed || known.trade !== people[index].trade || known.race !== people[index].race;
    });
    if (changed && this.#asked) void this.embody();
  }

  /** Gives everybody a body. Until then, and where it fails, whoever has one keeps it. */
  async embody() {
    const { bodies } = this, asked = this.#asked += 1;
    try {
      await bodies.opened();
      if (this.disposed || asked !== this.#asked) return;
      // Whoever has no name is told apart by their seed.
      const records = bodies.cast(this.drawn.map(({ person: { record } }) => ({ ...record, id: record.id ?? `nameless:${record.seed}` })), { key: 'place', culture: this.rules.realm });
      if (!records.length) return;
      const figures = await LibraryFigures.create(bodies, records[0].made.plan);
      if (this.disposed || asked !== this.#asked) figures.dispose();
      else this.#swap(figures, records);
    } catch (error) {
      if (!this.disposed) console.warn('The people of this place could not be built.', error);
    }
  }

  #swap(figures, records) {
    this.drawn.forEach((entry, index) => { entry.body = figures.add(records[index]); });
    this.figures?.dispose();
    this.figures = figures;
    this.group.add(figures.group);
    this.#write([]);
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
   * @param {?THREE.Camera} camera from where they are seen
   */
  update(seconds, hour, suns = [], camera = null) {
    const step = Math.min(MAX_STEP, seconds);
    this.routines.update(step, hour);
    if (!this.figures) return;
    this.#write(suns);
    if (camera) this.figures.update(this.drawn.map(({ body }) => body), step, camera);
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
    for (const { person, body } of this.drawn) this.figures.write(body, person, this.#lightOn(person, suns));
  }

  dispose() {
    this.disposed = true;
    this.figures?.dispose();
  }
}
