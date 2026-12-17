import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, clamp, cos, dot, float, floor, fract, length, max, mix, normalize, positionGeometry, positionWorld, sin, smoothstep, step, uv,
  varying, vec3, vec4,
} from 'three/tsl';
import { DAY_SUNS, readDay } from '../gen/DayBake.js';
import { bakeLighting } from '../gen/LightBake.js';
import { locationLight } from '../materials/LocationShading.js';
import { dwarfGeometry, lookOf } from './mockDwarves.js';
import { ResidentRoutines } from './ResidentRoutines.js';

/** Numbers to a person in the instance buffer, and where each group of four begins. */
const SIZE = 20, PLACE = 0, POSE = 4, LAMPS = 8, COAT = 12, HAIR = 16;
/** Light is read at the chest. */
const CHEST = 0.9;
/** How far legs and arms swing in walking, radians, and how far the body rises. */
const LEGS = 0.55, ARMS = 0.45, RISE = 0.035;
/** A smith's blows to a second and how high the hammer goes; how far others move at their work. */
const BLOWS = 1.1, LIFT = 1.5, BUSY = 0.32;
/** Arms held before the body: a smith's over the anvil, a trader's over the counter. */
const REACH = Object.freeze({ smith: 0.9, trader: 0.55 });
/** Cloth and skin beside the stone round them, whose maps are darker than its tint; and how soon bright light levels off. */
const DEPTH = 0.5, KNEE = 0.3;
const WRAP = 0.3, MAX_STEP = 0.25;
const SHADOW = Object.freeze({ radius: 0.46, strength: 0.5, over: 0.025 });

/** The turn of a limb about the x axis at its height, for a point or a direction. */
function turned(vector, angle, pivot) {
  const y = vector.y.sub(pivot), c = cos(angle), s = sin(angle);
  return vec3(vector.x, y.mul(c).sub(vector.z.mul(s)).add(pivot), y.mul(s).add(vector.z.mul(c)));
}

/** People in the light of the place: no lamps of the scene reach them, so they carry what is baked where they stand. */
function personMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({ name: 'location-residents', fog: true, alphaTest: 0.5 });
  const place = attribute('place', 'vec4'), pose = attribute('pose', 'vec4'), lamps = attribute('lamps', 'vec4'), coat = attribute('coat', 'vec4'), hair = attribute('hairTone', 'vec4');
  const limb = attribute('limb', 'vec4'), tint = attribute('tint', 'vec4');
  // Positive angles bring a limb forward.
  const angle = limb.x.mul(pose.x).add(limb.y.mul(pose.y)).add(limb.z.mul(pose.z)).negate();
  const facing = (v) => vec3(v.x.mul(cos(place.w)).add(v.z.mul(sin(place.w))), v.y, v.z.mul(cos(place.w)).sub(v.x.mul(sin(place.w))));
  material.positionNode = facing(turned(positionGeometry, angle, limb.w)).mul(hair.w).add(place.xyz);
  const normal = normalize(varying(facing(turned(attribute('normal', 'vec3'), angle, float(0)))));
  // Seen through a doorway one comes and goes speck by speck.
  const speck = floor(varying(positionGeometry).mul(70));
  material.opacityNode = step(fract(sin(dot(speck, vec3(12.99, 78.23, 37.72))).mul(43758.55)), varying(pose.w).sub(0.001));

  const { day } = locationLight, albedo = varying(mix(mix(tint.rgb, tint.rgb.mul(coat.rgb), clamp(tint.w, 0, 1)), tint.rgb.mul(hair.rgb), clamp(tint.w.sub(1), 0, 1)));
  const facingUp = normal.y.mul(0.5).add(0.5), toCarried = locationLight.carriedPosition.sub(positionWorld), away = length(toCarried);
  const carried = locationLight.carriedColor.mul(clamp(away.div(max(locationLight.carriedRange, 1e-3)).oneMinus(), 0, 1).pow(2));
  const light = mix(locationLight.ambientDown, locationLight.ambientUp, facingUp)
    .add(varying(lamps.rgb).mul(facingUp.mul(0.5).add(0.6)))
    .add(day.sky.mul(varying(coat.w)).mul(facingUp.mul(0.75).add(0.35)))
    .add(day.sun.mul(varying(lamps.w)).mul(clamp(dot(normal, day.sunDirection).add(WRAP).div(1 + WRAP), 0, 1)))
    .add(carried.mul(clamp(dot(normal, toCarried.div(max(away, 1e-3))).add(0.3), 0, 1)));
  const level = light.div(dot(light, vec3(0.2126, 0.7152, 0.0722)).mul(KNEE).add(1));
  // Folds and the space between the legs are dark.
  const hollow = smoothstep(0.1, 1, varying(positionGeometry.y)).mul(0.3).add(0.7);
  const edge = clamp(dot(normal, normalize(cameraPosition.sub(positionWorld))), 0, 1).mul(0.25).add(0.75);
  material.colorNode = vec4(albedo.mul(level).mul(edge).mul(hollow).mul(DEPTH), 1);
  return material;
}

/** The dark under somebody's feet: nothing else joins them to a floor whose light is baked. */
function shadowMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({ name: 'location-resident-shadow', transparent: true, depthWrite: false, fog: false });
  const place = attribute('place', 'vec4'), pose = attribute('pose', 'vec4');
  material.positionNode = vec3(positionGeometry.x, SHADOW.over, positionGeometry.y.negate()).mul(vec3(SHADOW.radius * 2, 1, SHADOW.radius * 2)).add(place.xyz);
  material.colorNode = vec3(0);
  material.opacityNode = smoothstep(0.08, 0.5, length(uv().sub(0.5))).oneMinus().mul(SHADOW.strength).mul(varying(pose.w));
  return material;
}

/** An instanced copy of a geometry that reads its people from `data`. */
function peopled(geometry, data) {
  const instanced = new THREE.InstancedBufferGeometry();
  for (const [name, attributeOf] of Object.entries(geometry.attributes)) instanced.setAttribute(name, attributeOf);
  instanced.setIndex(geometry.index);
  for (const [name, offset] of [['place', PLACE], ['pose', POSE], ['lamps', LAMPS], ['coat', COAT], ['hairTone', HAIR]]) {
    instanced.setAttribute(name, new THREE.InterleavedBufferAttribute(data, 4, offset));
  }
  instanced.instanceCount = data.count;
  return instanced;
}

/** What light falls on a walker at each point of the ways. */
function lightWays({ points }, { grid, lights, dayBake }, { absorption, bakeGain = 1 }) {
  const positions = new Float32Array(points.flatMap(({ x, y, z }) => [x, y + CHEST, z])), normals = new Float32Array(points.flatMap(() => [0, 1, 0]));
  const lamps = bakeLighting({ grid, positions, normals, lights, iceAt: () => 0, wrapAt: () => 1, absorption });
  const { value: bytes } = exhaust(dayBake.vertices(positions, normals, { array: lamps.shade, size: lamps.shade.length / points.length }));
  return points.map((_, index) => ({ lamps: Array.from(lamps.light.subarray(index * 3, index * 3 + 3), (value) => value * bakeGain), ...readDay(bytes, index) }));
}

function exhaust(steps) {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step;
}

/** The people one sees in a location, each look drawn at once. */
export class LocationResidents {
  #light;

  /**
   * @param {object} options
   * @param {import('../LocationBuilder.js').LocationBuilder} options.builder built, with its `residents`
   * @param {object} options.lighting the site's profile
   * @param {number} options.hour
   */
  constructor({ builder, lighting, hour }) {
    const { walks, people } = builder.residents;
    this.group = new THREE.Group();
    this.group.name = 'location-residents';
    this.routines = new ResidentRoutines({ walks, people, hour });
    this.#light = lightWays(walks, builder, lighting);
    this.seconds = 0;
    const looks = Map.groupBy(this.routines.people.map((person) => ({ person, look: lookOf(person.record) })), ({ look }) => look.figure);
    const material = personMaterial(), shadow = shadowMaterial(), ground = new THREE.PlaneGeometry(1, 1);
    this.sets = [...looks].map(([figure, members]) => {
      const data = new THREE.InstancedInterleavedBuffer(new Float32Array(members.length * SIZE), SIZE).setUsage(THREE.DynamicDrawUsage);
      members.forEach(({ look }, index) => {
        new THREE.Color(look.cloth).toArray(data.array, index * SIZE + COAT);
        new THREE.Color(look.hair).toArray(data.array, index * SIZE + HAIR);
        data.array[index * SIZE + HAIR + 3] = look.height;
      });
      for (const [geometry, own] of [[dwarfGeometry(figure), material], [ground, shadow]]) {
        const mesh = new THREE.Mesh(peopled(geometry, data), own);
        // Where they stand is known to the shader only.
        mesh.frustumCulled = false;
        this.group.add(mesh);
      }
      return { data, members: members.map(({ person }) => person) };
    });
    this.#write(new Array(DAY_SUNS).fill(1 / DAY_SUNS));
  }

  /**
   * @param {number} seconds since the last call
   * @param {number} hour
   * @param {number[]} suns how much each baked sun counts (LocationDaylight)
   */
  update(seconds, hour, suns) {
    const step = Math.min(MAX_STEP, seconds);
    this.seconds += step;
    this.routines.update(step, hour);
    this.#write(suns);
  }

  #write(suns) {
    for (const { data, members } of this.sets) {
      members.forEach((person, index) => {
        const { array } = data, at = index * SIZE, { stride, record: { trade } } = person, swing = Math.sin(person.phase) * stride;
        const a = this.#light[person.here], b = this.#light[person.next], between = (x, y) => x + (y - x) * person.share;
        const reach = person.working ? REACH[trade] ?? 0 : 0, beat = this.seconds * BLOWS + person.late;
        // A blow falls faster than the hammer rises.
        const blow = trade === 'smith' ? LIFT * (1 - Math.abs((beat % 1) * 2 - 1) ** 3) : Math.max(0, Math.sin(beat * 1.7)) * BUSY;
        const steady = trade === 'guard' ? 0.2 : 1;
        array.set([person.x, person.y + Math.abs(Math.cos(person.phase)) * RISE * stride, person.z, person.yaw], at + PLACE);
        array.set([swing * LEGS, -swing * ARMS * steady + reach + (reach ? blow : 0), swing * ARMS * steady + reach * 0.8, person.shown], at + POSE);
        for (let channel = 0; channel < 3; channel += 1) array[at + LAMPS + channel] = between(a.lamps[channel], b.lamps[channel]);
        array[at + LAMPS + 3] = suns.reduce((sum, share, sun) => sum + share * between(a.suns[sun], b.suns[sun]), 0);
        array[at + COAT + 3] = between(a.sky, b.sky);
      });
      data.needsUpdate = true;
    }
  }
}
