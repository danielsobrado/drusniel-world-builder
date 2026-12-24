import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { load } from 'js-yaml';
import * as THREE from 'three/webgpu';
import { float, vec3 } from 'three/tsl';
import { buildShader, shaderTestRenderer } from './helpers/buildShader.js';
import { clearSkyShare, groundBounceColor } from '../src/editor/stylized/sky/skyBounce.js';
import { mixSkyLooks, overcastSkyLook, resolveSkyLook } from '../src/editor/stylized/sky/SkyLook.js';
import { TownLampPool } from '../src/editor/towns/TownLampPool.js';
import { buildingDoor } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { duskFromSky } from '../src/editor/world/settlements/view/SettlementDusk.js';
import { settlementInteriorArrays } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { updateSettlementSunlight } from '../src/editor/world/settlements/view/SettlementWindowLight.js';
import { createInteriorMeshes } from '../src/editor/world/settlements/view/interior/InteriorMeshes.js';
import {
  openingKey, openingFill, nightBounce, roomFireGain, updateOpeningLight, windowGain,
} from '../src/editor/world/settlements/view/interior/OpeningLight.js';
import { LocationScene } from '../src/editor/locations/LocationScene.js';
import { LocationLightPool } from '../src/editor/locations/LocationLightPool.js';
import {
  createLocationMaterial, geometryNormal, locationLight, shadeSurface,
} from '../src/editor/locations/materials/LocationShading.js';
import { shadeIceSurface } from '../src/editor/locations/materials/ice/IceLighting.js';

const sky = load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8')).stylizedSurface.sky;

test('cloud cover weakens shadows without turning on the town at noon', () => {
  const noon = resolveSkyLook(sky, 'highfield');
  const storm = overcastSkyLook(noon, 1, 1);
  assert.equal(duskFromSky({ look: storm }), 0);
  assert.ok(clearSkyShare(storm) < clearSkyShare(noon));
  const evening = resolveSkyLook(sky, 'emberfall');
  const night = resolveSkyLook(sky, 'moonrise');
  let previous = 0;
  for (let i = 0; i <= 20; i++) {
    const dusk = duskFromSky({ look: mixSkyLooks(evening, night, i / 20) });
    assert.ok(dusk >= previous);
    previous = dusk;
  }
  assert.equal(previous, 1);
});

test('the incident sky and key tint ground bounce without raising its luminance', () => {
  const look = resolveSkyLook(sky, 'emberfall');
  const base = new THREE.Color(look.groundLightColor);
  const result = groundBounceColor(look, new THREE.Color(look.highColor), 0.5, new THREE.Color());
  const luma = c => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
  assert.ok(!result.equals(base));
  assert.ok(Math.abs(luma(result) - luma(base)) < 1e-7);
});

test('town lamps follow room ownership, dusk and origin changes with a fixed light count', () => {
  const scene = new THREE.Scene();
  const pool = new TownLampPool(scene);
  const street = { position: [1, 2, 0], energy: 10 };
  const hearth = { position: [2, 2, 0], energy: 100, interiorId: 'home' };
  const towns = [{ layout: { anchor: { x: 100, z: 0 }, lights: [street, hearth] } }];
  const walker = { x: 100, y: 1, z: 0 };
  const update = (id, dusk, x, dt) => pool.update(towns, walker, id, { x, z: 0 }, dusk, dt);
  update(null, 0, 0, 1);
  assert.ok(scene.children.every(light => light.intensity === 0));
  update(null, 1, 0, 1);
  const lamp = pool.slots.find(slot => slot.source === street).light;
  const level = lamp.intensity;
  assert.ok(level > 0);
  update('home', 1, 100, 0.02);
  assert.equal(lamp.position.x, 1);
  assert.ok(lamp.intensity > 0 && lamp.intensity < level);
  update('home', 0, 100, 1);
  assert.deepEqual(pool.slots.map(slot => slot.source).filter(Boolean), [hearth]);
  assert.equal(scene.children.length, 4);
  pool.dispose();
  assert.equal(scene.children.length, 0);
});

test('room uniforms contain linear colour values and the moon cannot act as direct sunlight', () => {
  const hemi = new THREE.HemisphereLight('#abcfff', '#666666', 1);
  updateSettlementSunlight({ direction: new THREE.Vector3(1, 0, 0), color: '#ffc080', intensity: 3 });
  updateOpeningLight(hemi, 0);
  for (const colour of [openingFill, openingKey]) assert.ok(colour.value.toArray().every(v => Number.isFinite(v) && v > 0));
  assert.ok(openingKey.value.r > openingKey.value.b);
  assert.ok(windowGain.value > 0);
  // By day a room keeps some of its sky light in every corner, and less than reaches its openings.
  assert.ok(nightBounce.value.g > 0 && nightBounce.value.g < openingFill.value.g);
  updateOpeningLight(hemi, 0, 0);
  assert.equal(windowGain.value, 0);
  assert.ok(openingFill.value.g > 0);
  updateOpeningLight(hemi, 1);
  assert.equal(openingKey.value.r, 0);
  assert.ok(nightBounce.value.b > nightBounce.value.r && nightBounce.value.g < 0.13);
  assert.ok(roomFireGain.value > 0 && roomFireGain.value < 1);
});

test('a tavern packs three opening weights and yaw into four bytes and keeps float flame seeds', () => {
  const building = { kind: 'tavern', variant: 0, x: 0, z: 0, pad: 0, yaw: Math.PI / 2,
    door: buildingDoor('granite-slate', 'tavern', 0) };
  const meshes = createInteriorMeshes(settlementInteriorArrays({ buildings: [building] }), null);
  const mesh = meshes.find(m => m.userData.interiorKey === 'wood');
  const packed = mesh.geometry.getAttribute('sky');
  assert.equal(packed.array.byteLength, mesh.geometry.getAttribute('position').count * 4);
  assert.equal(packed.normalized, true);
  assert.equal(packed.itemSize, 4);
  for (let channel = 0; channel < 3; channel++) {
    assert.ok(packed.array.some((v, i) => i % 4 === channel && v > 0 && packed.array[i - channel + 3] === 64));
  }
  const flame = meshes.find(m => m.userData.interiorKey === 'flame');
  assert.ok(flame.geometry.attributes.sky.array instanceof Float32Array);
  assert.ok(flame.geometry.attributes.fire.array.some(v => v > 0));
  for (const forceWebGL of [false, true]) {
    buildShader(flame, shaderTestRenderer({ forceWebGL }));
    const shader = buildShader(mesh, shaderTestRenderer({ forceWebGL }));
    assert.match(shader.vertexShader, /cos\(/);
    assert.match(shader.vertexShader, /windowFrame/);
    assert.match(shader.fragmentShader, /fwidth/);
    assert.doesNotMatch(shader.vertexShader, /\b(?:NaN|undefined)\b/);
  }
});

test('a prepared cave leaves the active lights alone and fades on elapsed time', () => {
  function weight(steps) {
    const light = { x: 0, y: 0, z: 0, intensity: 1, range: 6, color: [1, 1, 1] };
    const pool = new LocationLightPool([light]);
    pool.update(light, 0);
    assert.equal(pool.slots[0].weight, 1);
    new LocationLightPool([]).dispose();
    assert.ok(locationLight.dynamicLights[0].color.value.r > 0);
    for (let i = 1; i <= steps; i++) pool.update({ ...light, x: 100 }, i / (30 * steps));
    const result = pool.slots[0].weight;
    pool.dispose();
    return result;
  }
  assert.ok(Math.abs(weight(1) - weight(2)) < 1e-7);
});

test('stone and ice generate filtered specular lighting on both backends', () => {
  const geometry = new THREE.BoxGeometry();
  for (const [name, size] of [['bakeLight', 3], ['bakeDir', 3], ['bakeShade', 4]]) {
    geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * size), size));
  }
  for (const shade of [shadeSurface, shadeIceSurface]) {
    const colour = shade({ albedo: vec3(1), normal: geometryNormal, roughness: float(0.4) });
    const mesh = new THREE.Mesh(geometry, createLocationMaterial('fixture', colour));
    for (const forceWebGL of [false, true]) {
      const shader = buildShader(mesh, shaderTestRenderer({ forceWebGL }));
      assert.match(shader.fragmentShader, /dpdx|dFdx/);
    }
  }
});

test('the carried light follows the right shoulder and starts under cover in a cave', () => {
  const location = new LocationScene({ id: 'test', lighting: {
    background: '#000000', ambientUp: '#333333', ambientDown: '#222222',
    fog: { color: '#222222', density: 0.02 },
    carried: { sideOffset: 0.28, intensity: 1, color: '#ffaa55', range: 8 },
  } });
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(1, 2, 3);
  location.update(camera);
  assert.equal(locationLight.outdoors.value, 0);
  assert.ok(locationLight.carriedPosition.value.distanceTo(new THREE.Vector3(1.28, 1.65, 3)) < 1e-6);
  camera.rotation.y = Math.PI / 2;
  location.update(camera);
  assert.ok(locationLight.carriedPosition.value.distanceTo(new THREE.Vector3(1, 1.65, 2.72)) < 1e-6);
  location.dispose();
});

test('a full street lamp pool starts the closest hearth on the doorway frame', () => {
  const scene = new THREE.Scene();
  const pool = new TownLampPool(scene);
  const lamps = [1, 2, 3, 5].map(x => ({ position: [x, 1, 0], energy: 10 }));
  const hearth = { interiorId: 'hall', position: [2, 1, 0], energy: 90 };
  const origin = { x: 0, z: 0 };
  const towns = [{ layout: { anchor: origin, lights: [...lamps, hearth] } }];
  const walker = { ...origin, y: 1 };
  pool.update(towns, walker, null, origin, 1, 1);
  assert.equal(pool.slots.filter(slot => slot.light.intensity > 0).length, 4);
  pool.update(towns, walker, 'hall', origin, 1, 1 / 60);
  const incoming = pool.slots.find(slot => slot.source === hearth);
  assert.ok(incoming.light.intensity > 0 && incoming.light.intensity < 1);
  assert.equal(pool.slots.filter(slot => slot.source === lamps[3]).length, 0);
  assert.equal(pool.slots.filter(slot => slot.light.intensity > 1).length, 3);
  assert.equal(scene.children.length, 4);
  pool.dispose();
});
