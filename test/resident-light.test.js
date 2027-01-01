import assert from 'node:assert/strict';
import test from 'node:test';
import { cameraPosition, positionWorld, vec2, vec3, float } from 'three/tsl';
import { bakeLighting } from '../src/editor/locations/gen/LightBake.js';
import { carriedReach, locationLight } from '../src/editor/locations/materials/LocationShading.js';
import { residentLight } from '../src/editor/locations/residents/residentLight.js';
import { evaluateShaderNode } from './helpers/evaluateShaderNode.js';

const WAYS = { up: [0, 1, 0], east: [1, 0, 0], west: [-1, 0, 0] }, black = [0, 0, 0], luma = ([r, g, b]) => r * 0.2126 + g * 0.7152 + b * 0.0722;
/** The light on somebody of a plain grey, seen from straight before the side asked for. */
const seen = (way, { lamps = black, toward = [0, 0] } = {}) => luma(evaluateShaderNode(residentLight({ albedo: vec3(1), normal: vec3(...WAYS[way]), lamps: vec3(...lamps), sun: float(0), sky: float(0), toward: vec2(...toward) }),
  { values: new Map([[positionWorld, black], [cameraPosition, WAYS[way]]]) }));

test('a person is shaded as the bake shades stone that stands there', () => {
  for (const light of [locationLight.ambientUp, locationLight.ambientDown, locationLight.carriedColor]) light.value.setScalar(0);
  const air = { min: { y: -50 }, ny: 1000, voxel: 0.1, airCells: () => 1000, sample: () => 1000, solidAt: () => false };
  const normals = new Float32Array(Object.values(WAYS).flat()), positions = new Float32Array(9);
  const lights = [{ x: 2, y: 6, z: 0, color: [1, 0.8, 0.6], range: 30, flat: true }];
  const bake = (wrap) => bakeLighting({ grid: air, positions, normals, lights, iceAt: () => 0, wrapAt: () => wrap, absorption: { rock: [1, 1, 1], ice: [1, 1, 1] } });
  const stone = bake(0).light, body = bake(1), length = Math.hypot(...body.dir.slice(0, 3));
  const lit = { lamps: [...body.light.slice(0, 3)], toward: [body.dir[0] / length, body.dir[2] / length] };
  const [up, east, west] = Object.keys(WAYS).map((way) => seen(way, lit)), wall = [0, 3, 6].map((at) => luma(stone.slice(at, at + 3)));
  assert.ok(up > east && east > west, 'the lamp stands over them to the east');
  assert.ok(Math.abs(east / up - wall[1] / wall[0]) < 0.2, `${east / up} for ${wall[1] / wall[0]}`);
  assert.ok(west / up < 0.25);
});

test('the walker\'s lamp reaches a person as it reaches a wall, and is lost in a bright place', () => {
  locationLight.carriedColor.value.setScalar(1);
  locationLight.carriedPosition.value.set(0, 2.5, 0);
  const wall = luma(evaluateShaderNode(carriedReach(float(2.5))));
  const alone = seen('up'), over = seen('up', { lamps: [4, 4, 4] });
  assert.ok(alone > 0 && alone <= wall);
  locationLight.carriedColor.value.setScalar(0);
  assert.ok(over - seen('up', { lamps: [4, 4, 4] }) < alone / 3);
});
