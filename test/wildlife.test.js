import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { Object3D } from 'three';
import { Bestiary } from '../src/editor/creatures/Bestiary.js';
import { WildlifeSystem } from '../src/editor/creatures/WildlifeSystem.js';
import { beastGeometry } from '../src/editor/creatures/beastGeometry.js';
import { beastPose } from '../src/editor/creatures/beastPose.js';
import { inBurrow } from '../src/editor/creatures/burrow.js';
import { MOOD, goTowards, instinct } from '../src/editor/creatures/instinct.js';
import { Combat } from '../src/editor/combat/Combat.js';
import { PlayerVitals } from '../src/editor/player/PlayerVitals.js';
import { SettlementField } from '../src/editor/world/settlements/SettlementField.js';

const config = yaml.load(readFileSync('config/wildlife.yaml', 'utf8'));
const TILE = 2, STEP = 1 / 30;

test('every animal is sound, stands on its feet, and costs no more than a person', () => {
  for (const [name, { plan }] of Object.entries(config.species)) {
    const geometry = beastGeometry(plan), { position, normal, limb, tint, hinge } = geometry.attributes;
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    assert.ok([position, normal, limb, tint, hinge].every(({ array }) => array.every(Number.isFinite)), name);
    assert.ok(min.y > -0.07 && min.y < 0.05, `${name} stands at ${min.y}`);
    assert.ok(max.y > plan.back * 0.9 && max.z - min.z > plan.long, name);
    assert.ok(geometry.index.count / 3 < 2400, `${name}: ${geometry.index.count / 3} triangles`);
    for (const group of [0, 1, 2]) if (plan.body !== 'spider' || group < 2) assert.ok(limb.array.some((value, at) => at % 4 === group && value > 0), `${name} moves nothing with ${group}`);
  }
});

test('a mistake in the list of animals is named', () => {
  const broken = (change) => () => { const copy = structuredClone(config); change(copy); return new Bestiary(copy); };
  assert.throws(broken(({ species }) => { delete species.wolf.leash; }), /wolf needs/);
  assert.throws(broken(({ herds }) => { herds[0].of.unicorn = [1, 1, 1]; }), /no "unicorn"/);
  assert.throws(broken(({ towns }) => { towns.of.unicorn = 1; }), /no "unicorn" for the towns/);
});

test('there is game in every biome with ground, and beasts for a cave in each', () => {
  const bestiary = new Bestiary(config);
  for (let biome = 1; biome <= 12; biome += 1) for (let seed = 0; seed < 50; seed += 1) {
    const herd = bestiary.livingAt('herds', biome, seed * 7919), den = bestiary.livingAt('dens', biome, seed * 7919);
    assert.ok(herd.count > 0 && den.count > 0);
    assert.equal(config.species[den.name].temper, 'fierce', 'what lives in a cave defends it');
  }
  assert.equal(bestiary.livingAt('herds', 0, 5), null);
});

test('shy animals run until they feel safe; fierce ones come, stand over one, and give up at the end of their leash', () => {
  const shy = { temper: 'shy', notice: 10, wander: 8 }, fierce = { temper: 'fierce', notice: 10, leash: 30, reach: 2, wander: 8 };
  const at = (person, personFromHome = person, fromHome = 0) => ({ person, personFromHome, fromHome });
  assert.equal(instinct(MOOD.calm, shy, at(11)), MOOD.calm);
  assert.equal(instinct(MOOD.calm, shy, at(9)), MOOD.flee);
  assert.equal(instinct(MOOD.flee, shy, at(15)), MOOD.flee);
  assert.equal(instinct(MOOD.flee, shy, at(23)), MOOD.calm);
  assert.equal(instinct(MOOD.calm, fierce, at(9)), MOOD.chase);
  assert.equal(instinct(MOOD.chase, fierce, at(1.5)), MOOD.menace);
  assert.equal(instinct(MOOD.menace, fierce, at(2.5)), MOOD.menace);
  assert.equal(instinct(MOOD.chase, fierce, at(5, 31, 26)), MOOD.home);
  assert.equal(instinct(MOOD.home, fierce, at(Infinity, Infinity, 20)), MOOD.home);
  assert.equal(instinct(MOOD.home, fierce, at(Infinity, Infinity, 5)), MOOD.calm);
});

test('one goes round what stands in the way and never into it', () => {
  const mover = { x: 0, z: 0, yaw: 0 }, goal = { x: 0, z: 20 }, stands = (x, z) => !(Math.abs(x) < 3 && z > 8 && z < 10);
  for (let step = 0; step < 900 && Math.hypot(goal.x - mover.x, goal.z - mover.z) > 0.5; step += 1) { goTowards(mover, goal, 3, STEP, stands); assert.ok(stands(mover.x, mover.z)); }
  assert.ok(Math.hypot(goal.x - mover.x, goal.z - mover.z) <= 0.5, `stuck at ${mover.x}, ${mover.z}`);
  assert.equal(goTowards({ x: 0, z: 0, yaw: 0 }, goal, 3, STEP, () => false), 0);
});

test('poses stay on the ground and within reason', () => {
  for (const [name, species] of Object.entries(config.species)) for (const mood of Object.values(MOOD)) for (let phase = 0; phase < 20; phase += 0.7) for (const [stride, haste] of [[0, 0], [1, 0], [1, 1]]) {
    const { rise, limbs } = beastPose(species, { phase, stride, haste, mood, seconds: phase * 1.3 });
    assert.ok(rise >= 0 && rise < species.plan.back * 0.5 && limbs.every((angle) => Math.abs(angle) < 2.2), name);
  }
});

/** A world of one town and one den on flat grass. */
function world({ biome = 8, combat = null } = {}) {
  const country = { culture: 1, stateName: 'Lumeshire', population: 1 };
  const field = new SettlementField({ settlements: [{ ...country, id: 1, name: 'Here', cellX: 0, cellZ: 0 }, { ...country, id: 2_000_001, name: '', population: 0, outpost: 'den', cellX: 300, cellZ: 0 }], tileSize: TILE, worldSeed: 5, sampleGround: () => 10, isBuildable: () => true });
  const generator = { worldSeed: 5, ensureSettlementField: () => field }, shift = { x: 1000, z: -500 };
  const terrainView = {
    worldStore: { generator, tileSize: TILE, getTile: () => biome }, getCanonicalHeight: () => 10, getCanonicalWater: () => null,
    floatingOrigin: { toRender: (x, z) => ({ x: x - shift.x, z: z - shift.z }) },
  };
  const free = (x, z) => field.cover(x / TILE, -z / TILE) === 0, system = new WildlifeSystem({ scene: new Object3D(), terrainView, config, canStand: free, combat });
  let time = 0;
  const run = (seconds, focus, person = null, each = () => {}) => { for (let at = 0; at < seconds; at += STEP) { system.update(STEP, focus, person, time += STEP * 1000); each(system); } };
  return { system, run, free, field };
}

test('the same animals are at the same places again, in town, in the wild and about a den', () => {
  const ids = (at) => { const { system, run } = world(); run(0.1, at); return [...system.animals.values()].map(({ id, name }) => `${id} ${name}`).sort(); };
  const town = ids({ x: 0, z: 0 }), den = ids({ x: 600, z: 0 });
  assert.deepEqual(town, ids({ x: 0, z: 0 }));
  assert.ok(town.some((id) => id.startsWith('town:1')) && den.some((id) => id.startsWith('den:2000001')) && den.some((id) => id.startsWith('herd:')));
  assert.ok(town.length <= config.most && den.length <= config.most);
});

test('they come and go with the player, and leave nothing behind', () => {
  const { system, run } = world();
  run(0.5, { x: 600, z: 0 });
  const [first] = system.animals.keys();
  run(3, { x: 5000, z: 0 });
  assert.ok(!system.animals.has(first));
  system.dispose();
  assert.equal(system.animals.size, 0);
  assert.equal(system.root.parent, null);
});

test('the beasts of a den go in and out by its mouth, come at who is near, and go home again', () => {
  const { system, run, free } = world(), focus = { x: 600, z: 0 }, beasts = () => [...system.animals.values()].filter(({ burrow }) => burrow);
  let inside = 0, outside = 0;
  run(90, focus, null, () => beasts().forEach(({ burrow, x, z }) => {
    const within = inBurrow(burrow, x, z);
    assert.ok(within || free(x, z), 'through the rock');
    if (within) inside += 1; else outside += 1;
  }));
  assert.ok(inside > 0 && outside > 0, `${inside} inside, ${outside} outside`);
  const [{ burrow: { mouth, chamber } }] = beasts(), out = Math.hypot(mouth.x - chamber.x, mouth.z - chamber.z);
  const person = { x: mouth.x + (mouth.x - chamber.x) / out * 5, z: mouth.z + (mouth.z - chamber.z) / out * 5 };
  run(12, focus, person, () => beasts().forEach(({ burrow, x, z }) => assert.ok(inBurrow(burrow, x, z) || free(x, z))));
  assert.ok(beasts().some(({ mood }) => mood === MOOD.menace));
  run(25, focus, null);
  assert.ok(beasts().every(({ mood }) => mood === MOOD.calm));
});

test('deer run from a person and not from a camera', () => {
  const { system, run } = world(), focus = { x: 600, z: 0 };
  run(1, focus);
  const shy = [...system.animals.values()].find(({ species }) => species.temper === 'shy'), { x, z } = shy, person = { x: x + 3, z };
  run(2, focus, person);
  assert.ok(Math.hypot(shy.x - person.x, shy.z - person.z) > 6);
});

const fight = (level) => {
  const vitals = new PlayerVitals(), blows = [], combat = new Combat({ config: yaml.load(readFileSync('config/combat.yaml', 'utf8')), vitals, level, onPlayerHurt: (blow) => blows.push(blow) });
  const place = world({ combat }), focus = { x: 600, z: 0 }, run = (seconds, person) => place.run(seconds, focus, person, () => combat.update(STEP));
  combat.foes = () => place.system.foes();
  run(0.2);
  const beasts = () => [...place.system.animals.values()].filter(({ burrow }) => burrow), [{ burrow: { mouth, chamber } }] = beasts(), out = Math.hypot(mouth.x - chamber.x, mouth.z - chamber.z);
  const person = { x: mouth.x + (mouth.x - chamber.x) / out * 5, y: 10, z: mouth.z + (mouth.z - chamber.z) / out * 5 };
  return { ...place, run, focus, person, beasts, vitals, blows, combat };
};

test('the beasts of a den bite who stands before it, and on peaceful leave them alone', () => {
  const { run, person, vitals, blows } = fight('normal');
  run(15, person);
  assert.ok(blows.length > 3 && vitals.levels.life < 0.8);
  const calm = fight('peaceful');
  calm.run(15, calm.person);
  assert.equal(calm.blows.length, 0);
  const above = fight('normal');
  above.run(15, { ...above.person, y: 16 });
  assert.equal(above.blows.length, 0, 'nobody is bitten up on a rock');
});

test('a slain beast falls, lies, fades and does not come back at once', () => {
  const { system, run, person, beasts, combat, focus } = fight('normal'), [beast] = beasts();
  beast.vigour.hurt(1000);
  run(3, person);
  assert.ok(system.animals.has(beast.id) && beast.shown > 0);
  assert.ok([...system.hostiles()].every((position) => position !== beast.position));
  run(combat.config.foes.lies + 2, null);
  assert.ok(!system.animals.has(beast.id) && combat.isBuried(beast.id));
  run(5, null);
  assert.ok(!system.animals.has(beast.id));
  combat.seconds += combat.config.foes.returns;
  run(1, null);
  assert.ok(system.animals.has(beast.id));
  assert.equal(focus.x, 600);
});
