import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ResidentNameplate } from '../src/editor/actors/ResidentNameplate.js';
import { residentManifest } from '../src/editor/actors/ResidentManifest.js';
import { generateLocation } from '../src/editor/locations/LocationBuilder.js';
import { LOCATION_GENERATORS } from '../src/editor/locations/generators/index.js';
import { LocationResidents } from '../src/editor/locations/residents/LocationResidents.js';
import { namedPlace } from '../src/editor/locations/residents/namedPlace.js';
import { PROFESSION_LABELS } from './helpers/namedPeople.js';
import { parts, wardrobe } from './helpers/people.js';
import { holds } from './helpers/stoneholdTowns.js';
import { cities } from './helpers/umbrakorTowns.js';

/** Every hold, and cities of each size: the pilot's three and the largest and the smallest of them all. */
const PILOT = [60, 113, 238];
const { settlements } = JSON.parse(readFileSync('public/world-sim/index.json', 'utf8'));
const bySize = cities.toSorted((a, b) => a.needs.population - b.needs.population);
const below = [...cities.filter(({ id }) => PILOT.includes(Number(id))), bySize[0], bySize.at(-1), ...holds];
const towns = below.map(({ id, site, town }) => {
  const { file } = settlements.find(({ sourceId }) => sourceId === Number(id)), document = JSON.parse(readFileSync(`public/world-sim/${file}`, 'utf8'));
  const builder = generateLocation(site, LOCATION_GENERATORS[site.generatorKey]);
  return { id: Number(id), town, site, document, builder, rules: site.params.people, slots: builder.residents.people };
});
const cast = ({ slots, rules, document }, before) => namedPlace({ slots, document, rules, wardrobe, before });

test('the export names the people of every town with a city or a hold below, and the game would find each by its name', () => {
  const names = new Map([...cities, ...holds].map(({ id, needs, town, site }) => [Number(id), site.settlement?.name ?? needs?.name ?? town.name]));
  assert.deepEqual(new Set(settlements.map(({ sourceId }) => sourceId)), new Set(names.keys()));
  for (const { sourceId, name, residents } of settlements) {
    assert.equal(name, names.get(sourceId));
    assert.ok(residents > 0, name);
  }
});

test('every grown person the simulator names in an underground town is in its city, of their own race', () => {
  for (const town of towns) {
    const { people, places } = cast(town), grown = town.document.residents.filter(({ role }) => role !== 'child');
    assert.equal(people.length, town.slots.length);
    assert.deepEqual(new Set(people.filter(({ person }) => person).map(({ id }) => id)), new Set(grown.map(({ id }) => id)), town.document.name);
    for (const resident of grown) {
      const record = people[places.get(resident.id)];
      assert.equal(record.race, wardrobe.raceOf(resident.identity.ancestryId), resident.id);
      assert.equal(record.person.name, `${resident.name} ${resident.family}`);
      assert.ok(wardrobe.suits(record.trade, { race: record.race, sex: resident.sex }), `${resident.id} cannot wear ${record.trade}`);
      const { home, work, haunts } = town.slots[places.get(resident.id)];
      assert.deepEqual([record.home, record.work, record.haunts], [home, work, haunts], 'the ways stay as they were');
    }
  }
});

test('they stand where they work: watchmen at the gates, traders at stalls, and nobody else behind a stall', () => {
  for (const town of towns) {
    const { people } = cast(town);
    for (const { post, person } of people) {
      if (!person || post === null) continue;
      assert.ok(PROFESSION_LABELS[post].includes(person.profession) || person.role === 'trader', `${person.profession} at the ${post} in ${town.document.name}`);
    }
  }
  assert.ok(towns.some((town) => cast(town).people.some(({ post, person }) => person && post !== null)));
});

test('people keep their place from one day to the next, and who is gone leaves it to somebody nameless', () => {
  const [town] = towns, first = cast(town), gone = town.document.residents.find(({ id }) => first.places.has(id));
  const later = { ...town.document, date: 'later', residents: town.document.residents.filter((resident) => resident !== gone).reverse() };
  const second = cast({ ...town, document: later }, first.places), at = first.places.get(gone.id);
  assert.equal(second.people[at], town.slots[at]);
  for (const [id, index] of second.places) assert.equal(index, first.places.get(id));
  assert.equal(second.people.find(({ person }) => person).person.date, 'later');
});

test('a person of an ancestry nothing is known of takes the race of the place', () => {
  const [town] = towns, residents = town.document.residents.map(({ identity, ...resident }) => resident);
  const { people } = cast({ ...town, document: { ...town.document, residents } });
  people.forEach(({ race }, index) => assert.equal(race, town.slots[index].race));
});

test('the figures of a place change with its people, and those near the player can be met', () => {
  const [{ site, builder, rules, document, slots }] = towns;
  const residents = new LocationResidents({ builder, lighting: site.lighting, people: { parts, wardrobe }, hour: 12, rules });
  assert.equal(residents.met.length, 0);
  residents.name(document);
  assert.equal(residents.named, document);
  assert.equal(residents.drawn.length, slots.length);
  for (const { person, figure } of residents.drawn) assert.equal(figure.look.key, wardrobe.look(person.record).key);
  const figures = residents.drawn.map(({ figure }) => figure);
  residents.name({ ...document, date: 'later' });
  assert.deepEqual(residents.drawn.map(({ figure }) => figure === figures.shift()).includes(false), false, 'nobody is drawn anew for another day');
  residents.update(0.1, 12);
  const [someone] = residents.met, nearest = (focus) => ResidentNameplate.prototype.nearest.call({ settings: { nameplateMeters: 4 } }, residents.met, focus);
  assert.ok(nearest(someone).record.person);
  assert.equal(nearest({ ...someone, y: someone.y + 400 }), null, 'not from another floor');
});

test('in the streets above, the simulator\'s people have their own race too', () => {
  for (const { town, document } of towns) {
    const manifest = residentManifest(town,
      { tileSize: 2, worldSeed: 7, settings: { maxPerSettlement: 60, wanderRadius: 18 }, spots: [{ x: 0, z: 0, kind: 'square' }], named: document, wardrobe });
    assert.ok(manifest.length > 0);
    // Capitals' paladins and some human villagers are our own models, without a race of the wardrobe.
    for (const { id: who, person, race } of manifest) if (race !== undefined) assert.equal(race, wardrobe.raceOf(person.ancestry), who);
  }
});
