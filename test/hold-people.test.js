import assert from 'node:assert/strict';
import test from 'node:test';
import { holdWalks } from '../src/editor/locations/generators/hold/holdWalks.js';
import { peopleHold } from '../src/editor/locations/generators/hold/peopleHold.js';
import { ResidentRoutines } from '../src/editor/locations/residents/ResidentRoutines.js';
import { holds, walkable } from './helpers/stoneholdTowns.js';
import { wardrobe } from './helpers/people.js';

const peopled = holds.map(({ id, plan, site }) => {
  const { nav, stood } = walkable(plan, site.params, site.seed), walks = holdWalks(plan, nav);
  return { id, plan, nav, stood, walks, people: peopleHold({ plan, walks, stood, carving: site.params.carving, rules: site.params.people, seed: site.seed }) };
});
const of = (people, trade) => people.filter((person) => person.trade === trade);

test('every hold has its watch, a smith to each forge, a trader to each stall, and people on every floor', () => {
  for (const { id, plan, stood, walks, people } of peopled) {
    assert.ok(of(people, 'deep-warden').length >= 1, `town ${id}: a watch`);
    assert.ok(of(people, 'deep-warden').every(({ hours }) => hours === null), `town ${id}: the watch keeps no hours`);
    assert.equal(of(people, 'forgeheart-master').length, plan.homes.filter(({ manner }) => manner === 'forge').length, `town ${id}: smiths`);
    assert.equal(of(people, 'trader').length, stood.filter(({ kind }) => kind === 'stall').length, `town ${id}: traders`);
    assert.ok(people.length <= 52);
    for (const person of people) assert.ok(wardrobe.knows(person.trade) && wardrobe.raceOf(person.race));
    const heights = new Set(people.map(({ home }) => Math.round(walks.points[home].y)));
    assert.ok(heights.size >= 2, `town ${id}: nobody on the terraces`);
  }
});

test('everybody can get from home to work and back, over ground one can stand on', () => {
  for (const { id, nav, walks, people } of peopled) {
    for (const { x, y, z } of walks.points) assert.ok(nav.standAt(x, z, y + 0.3) !== null, `town ${id}`);
    for (const { home, work, haunts, trade } of people) for (const goal of [...(work ? [work.point] : []), ...haunts]) {
      assert.ok(walks.towards(goal)[home] >= 0, `town ${id}: a ${trade} cannot get home`);
    }
  }
});

test('by day the streets are walked and by night only the watch is out, and nobody leaves the ground', () => {
  for (const { id, nav, walks, people } of peopled.slice(0, 6)) {
    const routines = new ResidentRoutines({ walks, people, hour: 12 }), begun = routines.people.map(({ x, z }) => ({ x, z }));
    const pass = (seconds, hour) => {
      for (let time = 0; time < seconds; time += 0.1) {
        routines.update(0.1, hour);
        if (Math.round(time * 10) % 10 === 0) for (const { x, y, z, record } of routines.people) assert.ok(nav.standAt(x, z, y + 0.35) !== null, `town ${id}: a ${record.trade} off the ground at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
    };
    pass(60, 12);
    assert.ok(routines.people.filter(({ x, z }, index) => Math.hypot(x - begun[index].x, z - begun[index].z) > 2).length >= 2, `town ${id}: nobody moves`);
    assert.ok(routines.people.every(({ shown }) => shown === 1));
    pass(240, 2);
    for (const { record, shown } of routines.people) assert.equal(shown, Number(record.trade === 'deep-warden'), `town ${id}: a ${record.trade} at night`);
    pass(240, 12);
    for (const { record, working } of routines.people) assert.equal(working, record.work !== null, `town ${id}: a ${record.trade} not at work`);
  }
});

test('people who stay at the same point stand beside one another, not in one another', () => {
  const { walks, nav } = peopled[0], open = ({ x, y, z }) => [0, 1, 2, 3, 4, 5].every((turn) => nav.standAt(x + Math.sin(turn * Math.PI / 3) * 0.85, z + Math.cos(turn * Math.PI / 3) * 0.85, y + 0.3) !== null);
  const point = walks.points.findIndex((at, index) => open(at) && walks.links[index].length > 1), home = walks.links[point][0].to ?? walks.links[point][0];
  const people = [1, 2, 3, 4].map((seed) => ({ trade: 'contract-hauler', race: 'dwarf', seed, hours: null, home, work: null, haunts: [point], post: null }));
  const routines = new ResidentRoutines({ walks, people, hour: 12 });
  const nearest = () => Math.min(...routines.people.flatMap((one, index) => routines.people.slice(index + 1).map((other) => Math.hypot(one.x - other.x, one.z - other.z))));
  assert.ok(nearest() > 0.8, `${nearest()} m apart at first`);
  for (let time = 0; time < 30; time += 0.1) routines.update(0.1, 12);
  assert.ok(nearest() > 0.8 && routines.people.every(({ stride }) => stride < 0.01), `${nearest()} m apart, and nobody treads on the spot`);
});

test('whoever walks the same way falls back behind the one ahead', () => {
  const { walks } = peopled[0], roads = walks.points.map((_, goal) => walks.towards(goal));
  const far = roads.flatMap((leads, goal) => leads.map((_, from) => [from, goal])).find(([from, goal]) => {
    let steps = 0;
    for (let at = from; at >= 0 && at !== goal && steps < 20; at = roads[goal][at]) steps += 1;
    return roads[goal][from] >= 0 && steps > 12;
  });
  const people = [1, 2].map((seed) => ({ trade: 'contract-hauler', race: 'dwarf', seed, hours: null, home: far[0], work: null, haunts: [far[1]], post: null }));
  const routines = new ResidentRoutines({ walks, people, hour: 12 });
  for (const person of routines.people) Object.assign(person, { here: far[0], next: far[0], stay: 100, pace: 1.1 });
  for (let time = 0; time < 5; time += 0.1) routines.update(0.1, 12);
  const [one, other] = routines.people;
  assert.ok(one.going > 0 && other.going > 0 && Math.hypot(one.x - other.x, one.z - other.z) > 0.9);
});
