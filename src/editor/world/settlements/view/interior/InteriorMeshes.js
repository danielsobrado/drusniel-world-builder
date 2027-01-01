import * as THREE from 'three/webgpu';
import { attribute, float, fwidth, mix, normalLocal, sin, smoothstep, texture, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { WORLD_NOISE_LAYERS } from '../../../../stylized/worldNoiseLayout.js';
import { worldNoiseField } from '../../../../stylized/worldNoise.js';
import { getForgedIronPbrMaps } from '../../../../assets/detailPbrMaps.js';
import { gradeTownMaterial } from '../../../../../render/materials/townGrade.js';
import { openingLight, openingNight, paneLight, roomFireGain } from './OpeningLight.js';
import { fireSheen, reliefGain } from './RoomShellMap.js';
import { weatherSurface } from './RoomWeathering.js';
import { materialDetail } from './RoomMicrodetail.js';
import { plainFinish, roomSurface } from './RoomSurface.js';
import { glassAfterglow } from './PatchGlow.js';
import { sourceFlicker, emberMaterial, flameMaterial, flicker, FIRE_MEAN, sparkMaterial } from './FireMaterials.js';

/** What a room is never darker than: the little light that finds its way in anywhere. */
const AMBIENT = vec3(0.035, 0.033, 0.042);
/** How deep a set's cavities shade, 0..1. */
const RELIEF = 0.75;
/** Which of a town's surface sets each textured interior material wears. */
const SURFACE_ROLE = Object.freeze({ wood: 'timber', plaster: 'plaster', stone: 'stone', props: 'props', furnishings: 'furnishings' });

/** What lies against a room's floor and walls and takes its light from their map. Small ware keeps its vertices', and its interpolators. */
const MAPPED = new Set(['wood', 'plaster', 'stone', 'cloth', 'props', 'furnishings']);

/**
 * A room surface. Unlit by the scene — the sun does not reach indoors — and lit
 * instead by what was baked into its vertices (InteriorBuilder): the fire and
 * candles, and the daylight of its openings, which goes with the day.
 */
function lit(base, glow, response, surface, key = null) {
  const baseFire = attribute('fire', 'vec3');
  const sample = response?.atlas?.sample(baseFire, attribute('sky', 'vec4'));
  const map = response?.atlas?.transport?.shellMap;
  if (map) sample.daylight = map.daylight(map.inside());
  const shell = map && MAPPED.has(key) ? { ...map.sample(), relief: map.relief, daylight: map.daylight(1) } : null;
  // WebGPU gives a material sixteen interpolators, so each scalar rides with a colour or another scalar.
  const baked = sample ? varying(vec4(sample.fire, shell ? shell.mask : 0)) : vec4(baseFire, 0);
  const beat = response?.emitters && varying(vec2(sourceFlicker(response.emitters), shell ? sample.hearth : 0));
  const covered = baked.w.clamp(0, 1);
  if (shell) sample.shell = Object.assign(shell, { covered });
  const arriving = shell ? mix(baked.rgb, shell.fire, covered) : baked.rgb;
  const turned = shell && surface?.normal && !surface.metal;
  const hearth = beat ? beat.y.clamp(0, 1) : 0;
  const lean = turned && mix(map.hearthLean().mul(hearth), shell.lean, covered);
  const fire = turned ? arriving.mul(reliefGain(surface.normal, normalLocal.normalize(), lean, map.relief)) : arriving;
  const motion = beat ? beat.x : flicker(response?.fireSpread);
  const modulation = response ? mix(FIRE_MEAN, motion, smoothstep(0, response.fireThreshold, fire.r)) : flicker();
  const local = AMBIENT.mul(shell ? mix(1, shell.open, covered) : 1).add(fire.mul(modulation)).mul(roomFireGain);
  const transport = response?.atlas?.transport;
  const atlas = surface?.metal && response?.atlas;
  const probe = atlas ? atlas.probes.sample(atlas.range.w.greaterThan(0)).mul(atlas.weight) : null;
  const highlight = atlas && response.highlightGain ? sample.highlight : null;
  const radiance = highlight ? fire.mul(modulation).mul(roomFireGain).mul(atlas.weight).mul(response.highlightGain) : null;
  const receiver = response?.shaft || surface?.metal
    ? { ...surface, shaft: response.shaft, environment: response.environment, local, probe, highlight, radiance } : surface;
  const room = openingLight(glow, receiver, light => base.mul(local.add(light)), sample);
  const sheen = turned ? fireSheen(surface, lean, arriving.mul(modulation).mul(roomFireGain), map.sheen) : null;
  const shown = sheen ? room.add(sheen) : room;
  return transport ? shown.add(transport.sample(surface, base)) : shown;
}

/**
 * The set's relief without a light direction (the baked light has none): its
 * AO and the cavities its normal map tilts away from the face darken, so joints,
 * pits and edges between stones read instead of a flat print.
 */
function relief(arm, normal) {
  const ao = arm ? arm.r : float(1);
  if (!normal) return ao;
  const facing = normal.z;
  return ao.mul(mix(float(1), smoothstep(0.45, 0.98, facing), RELIEF));
}

/**
 * How much of a set's own contrast a room keeps. Plaster sets carry stains for
 * weathered fronts; at arm's length indoors they read as black blotches.
 */
const CONTRAST = Object.freeze({ plaster: 0.3 });

export function litMaterial(set, contrast = 1, glow = null, response = null, key = null, wareFinishes = false) {
  const role = key === 'furnishings' && response?.microdetail ? 'props' : key;
  const spec = response?.materials[role];
  const arm = set?.arm && texture(set.arm, uv());
  const normal = set?.normal && texture(set.normal, uv()).rgb.mul(2).sub(1);
  const original = spec && roomSurface(spec, arm, normal);
  const detail = response?.microdetail?.[role];
  const finishSurface = original && detail ? materialDetail(original, key, detail) : original;
  const wear = response?.atlas?.transport?.wear;
  const surface = wear && finishSurface && !wareFinishes ? weatherSurface(finishSurface, role, wear) : finishSurface;
  const material = new THREE.MeshBasicNodeMaterial();
  const tint = attribute('color', 'vec4').rgb.mul(surface?.tint ?? 1);
  if (wareFinishes && surface) {
    const finish = plainFinish(surface, uv(), tint);
    material.colorNode = lit(tint.mul(finish.metal.oneMinus()), glow, response, finish, key);
    return material;
  }
  if (!set) {
    material.colorNode = lit(tint, glow, response, surface, key);
    return material;
  }
  const print = texture(set.color, uv()).rgb;
  // The set's own mean, from its smallest mip, so calming it keeps its tone.
  const calm = contrast < 1 ? mix(texture(set.color, uv()).level(12).rgb, print, contrast) : print;
  material.colorNode = lit(calm.mul(tint).mul(relief(arm, normal)), glow, response, surface, key);
  return material;
}

/**
 * Rugs and hangings: dyed wool, its fibre mottled by the shared world noise
 * (`micro` grit) and a fine weave across it, so it is cloth, not paint.
 */
function clothMaterial(glow, response) {
  const material = new THREE.MeshBasicNodeMaterial();
  const grit = worldNoiseField(WORLD_NOISE_LAYERS.micro)(uv().mul(1.7)).r;
  const thread = uv().mul(260);
  const footprint = fwidth(thread);
  const resolved = smoothstep(1, Math.PI, footprint.x.max(footprint.y)).oneMinus();
  const weave = sin(thread.x).mul(sin(thread.y)).mul(resolved).mul(0.06).add(0.97);
  material.colorNode = lit(attribute('color', 'vec4').rgb.mul(grit.mul(0.5).add(0.75)).mul(weave), glow, response, null, 'cloth');
  return material;
}

function skyMaterial(glow) {
  const material = new THREE.MeshBasicNodeMaterial();
  // By night the glass goes dark and gives back a little of the room's firelight.
  const reflection = attribute('fire', 'vec3').mul(0.1).mul(openingNight);
  const gradient = smoothstep(0, 0.48, uv().y).mul(0.52).add(0.72);
  const light = paneLight();
  material.colorNode = attribute('color', 'vec3').mul(glow?.afterglow ? light.add(glassAfterglow(glow, openingNight)) : light).mul(gradient).add(reflection);
  return material;
}

function exteriorTexturedMaterial(set, slot) {
  const material = new THREE.MeshStandardNodeMaterial({
    color: '#ffffff',
    map: set?.color ?? null,
    normalMap: set?.normal ?? null,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: set?.arm ?? null,
    aoMap: set?.arm ?? null,
    vertexColors: true,
    roughness: set ? 1 : 0.9,
    metalness: 0,
    envMapIntensity: 0.82,
  });
  material.userData.workshopSlot = slot;
  gradeTownMaterial(material, slot, { plastered: false });
  return material;
}

function materialFor(key, surfaces, { live, glow, response }) {
  if (key === 'flame') return flameMaterial(response?.fireSpread, response?.emitters);
  if (key === 'sparks') return sparkMaterial(live);
  if (key === 'ember') return emberMaterial(base => lit(base, glow), live, response?.fireSpread);
  if (key === 'sky') return skyMaterial(glow);
  // The doorway seen from the street stands in the sun like the house round it.
  if (key === 'exterior') return new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  if (key === 'exteriorWood') return exteriorTexturedMaterial(surfaces?.timber ?? null, 'wood');
  if (key === 'exteriorStone') return exteriorTexturedMaterial(surfaces?.stone ?? null, 'stone');
  // A furnishing seen from the street (an open door's leaf): the pack's atlas in the sun, graded as timber.
  if (key === 'exteriorFurnishings') return exteriorTexturedMaterial(surfaces?.furnishings ?? null, 'wood');
  if (key === 'exteriorIron') {
    const ironPbr = getForgedIronPbrMaps();
    return new THREE.MeshStandardNodeMaterial({
      color: '#ffffff',
      normalMap: ironPbr.normal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: ironPbr.arm,
      metalnessMap: ironPbr.arm,
      aoMap: ironPbr.arm,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.88,
      envMapIntensity: 1.05,
    });
  }
  if (key === 'cloth') return clothMaterial(glow, response);
  return litMaterial(SURFACE_ROLE[key] ? surfaces?.[SURFACE_ROLE[key]] ?? null : null, CONTRAST[key], glow, response, key, key === 'plain' && Boolean(surfaces?.props));
}

/**
 * Spatial batches share one material per role across the town. Their positions
 * stay in the original settlement frame, which the flicker's phase is read in.
 *
 * @param {object[]} batches from `settlementInteriorArrays`
 * @param {?object} surfaces the town's surface sets, by role
 * @param {Map<string, THREE.Material>} materials shared across installation slices
 * @param {{ live?: boolean, glow?: ?object }} options whether the hearth's level can change, and the town's PatchGlow
 */
export function createInteriorMeshes(batches, surfaces, materials = new Map(), { live = false, glow = null, response = null } = {}) {
  return batches.map(group => {
    const key = group.materialKey;
    const geometry = new THREE.BufferGeometry();
    if (live && (key === 'sparks' || key === 'ember')) {
      geometry.setAttribute('hearthLevel', new THREE.BufferAttribute(new Float32Array(group.positions.length / 3).fill(1), 1));
    }
    if (group.firePhase) geometry.setAttribute('firePhase', new THREE.BufferAttribute(new Uint8Array(
      group.firePhase.buffer, group.firePhase.byteOffset, group.firePhase.byteLength), 4, true));
    geometry.setAttribute('position', new THREE.BufferAttribute(group.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(group.normals, 3));
    if (group.windowFrame) {
      geometry.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(
        group.colors.buffer, group.colors.byteOffset, group.colors.byteLength), 4, true));
      geometry.setAttribute('windowFrame', new THREE.BufferAttribute(group.windowFrame, 4, true));
    } else {
      geometry.setAttribute('color', new THREE.BufferAttribute(group.colors, 3));
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(group.uvs, 2));
    geometry.setAttribute('fire', new THREE.BufferAttribute(group.fire, 3));
    const sky = group.sky;
    geometry.setAttribute('sky', sky instanceof Uint32Array
      ? new THREE.BufferAttribute(new Uint8Array(sky.buffer, sky.byteOffset, sky.byteLength), 4, true)
      : new THREE.BufferAttribute(sky, 1));
    geometry.setIndex(new THREE.BufferAttribute(group.indices, 1));
    if (group.boundingSphere) geometry.boundingSphere = group.boundingSphere;
    else geometry.computeBoundingSphere();
    let material = materials.get(key);
    if (!material) {
      const settings = response?.emitters && !group.firePhase ? { ...response, emitters: null } : response;
      material = materialFor(key, surfaces, { live, glow, response: settings });
      material.name = `settlement-interior-${key}`;
      materials.set(key, material);
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `${material.name}-${group.cellX}:${group.cellZ}-${group.part}`;
    mesh.userData.interiorKey = key;
    mesh.userData.interiorCell = `${group.cellX}:${group.cellZ}`;
    // Static local identity; the site's paving root follows the floating origin.
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = key.startsWith('exterior');
    mesh.castShadow = key === 'exteriorWood' || key === 'exteriorIron' || key === 'exteriorFurnishings';
    // Whole-scene warmup excludes these; the site's explicit publication prepares
    // each bounded batch before revealing the complete town.
    mesh.userData.skipWarmup = true;
    return mesh;
  });
}
