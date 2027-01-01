import assert from 'node:assert/strict';
import test from 'node:test';
import { cameraPosition, vec3 } from 'three/tsl';
import { indoorDepth, indoorShelter, outdoorShareNode } from '../src/editor/stylized/ambient/indoorShelter.js';
import { StylizedSkyView } from '../src/editor/stylized/StylizedSkyView.js';
import { stormAirLook } from '../src/editor/stylized/sky/stormAirLook.js';
import { sceneExposure } from '../src/render/sceneExposure.js';
import { evaluateShaderNode } from './helpers/evaluateShaderNode.js';

const yaw = 0.6, cos = Math.cos(yaw), sin = Math.sin(yaw);
const house = { x: 40, z: -30, cos, sin, halfWidth: 6, halfDepth: 4, top: 8 };
/** A point of the house from its middle, across its width and along its depth. */
const inHouse = (across, along, y = 2) => [house.x + cos * across + sin * along, y, house.z + sin * across - cos * along];
const outdoors = (eye, point) => evaluateShaderNode(outdoorShareNode(vec3(...point.map((value, axis) => value - eye[axis]))), { values: new Map([[cameraPosition, eye]]) });

function stand(eye) {
  indoorShelter.placement.value.set(house.x, house.z, cos, sin);
  indoorShelter.extent.value.set(house.halfWidth, house.halfDepth, house.top, indoorDepth(house, { x: eye[0], z: eye[2] }));
}

test('storm air is counted only past the walls of the building round the viewer', () => {
  const eye = inHouse(0, 0);
  stand(eye);
  assert.equal(outdoors(eye, inHouse(5, -3)), 0, 'the far corner of the room');
  assert.ok(Math.abs(outdoors(eye, inHouse(0, 40)) - 0.9) < 1e-6, 'the street through the door');
  assert.ok(Math.abs(outdoors(eye, inHouse(0, 0, 14)) - 0.5) < 1e-6, 'through the roof');
});

test('the air changes on the way through the doorway, without a step, and out of doors not at all', () => {
  let before = null;
  for (let along = house.halfDepth + 1; along > 0; along -= 0.05) {
    const eye = inHouse(0, along);
    stand(eye);
    const share = outdoors(eye, inHouse(0, -3.5));
    if (along > house.halfDepth) assert.equal(share, 1);
    if (before !== null) assert.ok(before - share >= -1e-9 && before - share < 0.06, `${along}`);
    before = share;
  }
  assert.ok(before < 1e-6);
  indoorShelter.extent.value.set(-1, -1, 0, 0);
  assert.equal(outdoors(inHouse(0, 0), inHouse(5, 0)), 1, 'no building');
});

test('a room is not exposed for the storm outside it', () => {
  const look = stormAirLook({ exposure: 0.9, fogColor: '#888888', ambientIntensity: 1 }, { storm: 1 });
  const sky = { look, exposureCompensation: {}, terrainView: {} }, exposed = (room) => { StylizedSkyView.prototype.applyExposure.call(sky, room); return sceneExposure.scale; };
  assert.equal(exposed(), look.exposure);
  assert.ok(look.exposure > 1.8);
  assert.ok(Math.abs(exposed({ scale: 1.1, indoors: 1 }) - 0.99) < 1e-9);
  assert.ok(exposed({ scale: 1, indoors: 0.5 }) > 0.9 && exposed({ scale: 1, indoors: 0.5 }) < look.exposure);
  sceneExposure.scale = 1;
});
