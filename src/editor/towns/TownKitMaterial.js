import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  attribute,
  clamp,
  dot,
  float,
  instanceColor,
  int,
  mix,
  modelWorldMatrix,
  mx_noise_float,
  normalLocal,
  normalMap,
  normalWorld,
  normalWorldGeometry,
  parallaxDirection,
  positionGeometry,
  positionLocal,
  screenCoordinate,
  sin,
  smoothstep,
  step,
  texture,
  time,
  uniform,
  uniformArray,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';

import { WEATHER_FAMILIES, treadPaving, weatherTownLayers } from '../../render/materials/townWeathering.js';
import { blendCoat } from '../../render/materials/surfaceLayers/PbrCoatBlend.js';
import { mossCoat } from '../stylized/surfaceCoatings/MossCoat.js';
import { snowCoat } from '../stylized/surfaceCoatings/SnowCoat.js';
import { surfaceCoatings } from '../stylized/surfaceCoatings/SurfaceCoatingConfig.js';
import { TOWN_WET_FAMILIES, wetTownSurface } from '../../render/materials/townWetness.js';
import { filterSpecularRoughness } from '../../render/materials/specularAntialiasing.js';
import { buildingShadeEmission } from '../stylized/forest/foliageLight.js';
import { groundTownFoundation } from '../../render/materials/townGroundContact.js';
import { sampleWorldWind } from '../weather/wind/worldWindState.js';
import { NEUTRAL_CHARACTER } from '../stylized/surfaceCharacter/characterRule.js';
import { surfaceCharacter } from '../stylized/surfaceCharacter/SurfaceCharacterConfig.js';
import { KIT_DATA_ATTRIBUTE } from './TownKitGeometry.js';
import { RENDER_PALETTE, ROLE, surfaceOf } from './TownKitSurfaces.js';
import { publishCoatCoverage } from '../stylized/surfaceCoatings/CoatCoverage.js';
import { orientedScreenDitherThreshold } from '../stylized/lod/screenDither.js';
import { TIMED_FADE_SECONDS, timedFadeNode } from '../stylized/lod/timedFade.js';
import { applySunGapOutdoorSolid } from '../stylized/forest/understoryShadowTransmittance.js';
import {
  realismAlbedo, realismFilterDetail, realismNormal, realismRoughness, sampleTownKitRealism, townKitRealismRows,
} from './TownKitRealism.js';

/**
 * The one material every opaque town surface draws with.
 *
 * Harmonised with the stylized rock and terrain pipeline: restrained relief,
 * muted painterly saturation, warm limestone dust weathering, and shared
 * sky-fill + ground-bounce + distance air in-scatter (`buildingShadeEmission`).
 */

const SNOW = vec3(0.9, 0.93, 0.98);
/** Snow's roughness when the snow coat is off. */
const PLAIN_SNOW_ROUGHNESS = 0.62;
/** How far up the hold band climbs as a town's snow thins: a light fall lies only on the flattest faces. */
const THIN_LIFT = 0.4;

export const townKitShared = Object.freeze({
  /** Evening blend shared with procedural settlements. */
  dusk: uniform(0),
  /** Albedo grade over the scans: brightness lift, saturation, crevice depth, relief. */
  albedoLift: uniform(1.18),
  // Neutral: a town's own render, timber and roof colours are its character.
  saturation: uniform(1),
  creviceDepth: uniform(0.32),
  reliefScale: uniform(0.92),
});

/** Decodes TownModuleInstances.seedColour; `grounded` is 1 on a ground-floor piece. */
function seedChannels() {
  const channels = clamp(instanceColor.sub(0.9).mul(10), 0, 1);
  const steps = instanceColor.x.sub(0.9).mul(80).add(0.1);
  return {
    x: steps.floor().div(7).clamp(0, 1),
    y: channels.y,
    z: channels.z,
    grounded: step(0.3, steps.fract()),
  };
}

/** `characterDraw` (surfaceCharacter/characterRule.js) in the shader, on the kit's own per-building rolls. */
function buildingGathered(seed, biome) {
  const { enabled, buildings } = surfaceCharacter();
  if (!enabled || !buildings.enabled) return null;
  const t = vec3(seed.y, seed.z, seed.y.mul(5.3).add(seed.z.mul(3.7)).fract()).mul(2).sub(1);
  const square = t.mul(t);
  return t.mul(square.mul(square).mul(0.65).add(0.35)).mul(buildings.spread).add(1).mul(biome);
}

/**
 * Smooth, non-repeating-looking warp from a few incommensurate sines: far
 * cheaper than gradient noise, which matters here because it runs per vertex in
 * every shadow cascade too.
 */
function wobble(position) {
  const a = sin(position.x.mul(0.31).add(position.z.mul(0.17)).add(sin(position.z.mul(0.23)).mul(1.7)));
  const b = sin(position.z.mul(0.29).sub(position.x.mul(0.13)).add(sin(position.x.mul(0.19)).mul(1.9)));
  const c = sin(position.y.mul(0.37).add(position.x.mul(0.11)));
  return vec3(a.mul(0.04), a.mul(c).mul(0.012), b.mul(0.04));
}

/** Cloth in the world wind; only vertices with a sway weight pay for the wind fetch. */
const swayOffset = Fn(([weight]) => {
  const offset = vec3(0).toVar();
  If(weight.greaterThan(0.001), () => {
    // The wind field is in render space; positionLocal here is town space (after instancing).
    const world = sampleWorldWind(modelWorldMatrix.mul(vec4(positionLocal, 1)).xz);
    const phase = positionGeometry.y.mul(2.3).add(positionLocal.x.mul(0.7)).add(positionLocal.z.mul(0.5));
    const flutter = sin(time.mul(2.6).add(phase)).mul(0.6).add(sin(time.mul(4.1).add(phase.mul(1.7))).mul(0.25));
    const strength = world.envelope.clamp(0.4, 3).mul(0.07).mul(weight);
    offset.assign(vec3(world.direction.x, 0, world.direction.y).mul(strength.mul(flutter.add(0.8))));
  });
  return offset;
});

/**
 * @param {import('./TownKitAtlas.js').TownKitAtlas} atlas
 * @param {object} look resolved look (TownMaterialPalette.resolveLook)
 * @param {{ tier?: 'near' | 'far', realism?: object|null }} [options] `realism` from
 *   createTownKitRealism: near tiers with resident planes add the P2 surface terms
 */
export function createTownKitMaterial(atlas, look, { tier = 'near', realism = null } = {}) {
  const count = Math.max(1, atlas.rows.length);
  const table = () => uniformArray(new Array(count).fill(0).map(() => new THREE.Vector4()), 'vec4');
  const layers = table();
  const tints = table();
  const kinds = table();
  const relief = table();
  // Far tiers never bind the realism planes; nor does a material made before they were resident.
  const realismRows = realism?.resources && tier !== 'far' ? townKitRealismRows(count) : null;
  const snow = uniform(0);
  const gathered = uniform(new THREE.Vector3(...NEUTRAL_CHARACTER));
  // x: encoded timedFade (1 = static opaque, 0 = hidden, >=2 = GPU-clock fade),
  // y: mode (0 = timed whole-town swap, 1 = GPU distance split ring),
  // z: complementary dither direction (+1 near, -1 far), w: fade seconds.
  const lodFade = uniform(new THREE.Vector4(1, 0, tier === 'far' ? -1 : 1, TIMED_FADE_SECONDS));
  // xy: viewer position in town-local XZ; z: splitInner; w: splitOuter.
  const lodFocus = uniform(new THREE.Vector4(0, 0, 118, 142));
  const material = new THREE.MeshStandardNodeMaterial({ name: `TownKit ${look.key}${tier === 'far' ? ':far' : ''}` });
  // The kit has open panes (lunettes, oriel facets, roof cheeks) authored one-sided.
  material.side = THREE.DoubleSide;
  material.alphaToCoverage = true;
  material.userData.townKit = { layers, tints, kinds, relief, snow, gathered, lodFade, lodFocus, tier, realism: realismRows ? realism : null, realismRows };
  writeLook(material, atlas, look);

  const data = attribute(KIT_DATA_ATTRIBUTE, 'vec4');
  const id = int(data.z.add(0.5));
  const row = layers.element(id);
  const tint = tints.element(id);
  const kind = kinds.element(id);
  const surface = relief.element(id);
  const role = kind.x;
  const isRole = (value) => float(1).sub(clamp(role.sub(value).abs(), 0, 1));
  const seed = seedChannels();
  const place = positionLocal;
  const mistEdge = float(1).sub(uv().sub(vec2(0.5)).length().mul(2)).clamp(0, 1);
  const mistDrift = sin(time.mul(1.2).add(place.x.mul(2)).add(place.y)).mul(0.25).add(0.75);

  material.positionNode = positionLocal.add(wobble(positionLocal)).add(swayOffset(data.y));
  // Shadow cascades re-run the vertex stage for every town vertex: they get the
  // plain position (a few centimetres of wobble never shows in a shadow).
  material.castShadowPositionNode = positionLocal;

  // Parallax: lift pale faces (stones, slates) above dark joints.
  // Cobbles run continuously over the ground: each 2 m paving tile mapping the 1 m
  // scan in its own space repeated it as a visible grid.
  const isCobble = isRole(ROLE.cobble);
  const base = mix(uv(), place.xz, isCobble);
  const reliefHeight = dot(texture(atlas.albedo, base).depth(row.x).rgb, vec3(0.3, 0.55, 0.15));
  const flow = isRole(ROLE.water).add(isRole(ROLE.foam));
  const flame = isRole(ROLE.flame);
  const flamePhase = place.x.mul(3.1).add(place.z.mul(2.3));
  const flameSway = vec2(
    sin(time.mul(9.6).add(base.y.mul(11.0)).add(flamePhase)).mul(0.032).mul(base.y),
    sin(time.mul(14.2).add(base.x.mul(7.0)).add(flamePhase)).mul(0.014).mul(base.y),
  ).mul(flame);
  const st = base.sub(parallaxDirection.xy.mul(reliefHeight.sub(0.45).mul(surface.z).mul(townKitShared.reliefScale)))
    .add(vec2(0, time.mul(-0.6)).mul(flow))
    .add(flameSway);
  const albedoSample = texture(atlas.albedo, st).depth(row.x);
  const laid = albedoSample.rgb;
  const flicker = sin(time.mul(6.8).add(flamePhase)).mul(0.11)
    .add(sin(time.mul(13.7).add(flamePhase.mul(1.9)).add(place.y.mul(3.0))).mul(0.075))
    .add(sin(time.mul(21.4).add(base.y.mul(9.0))).mul(0.04))
    .add(1.06);
  // Only spray pixels and actively fading LOD transitions pay for dithering.
  // Settled opaque town walls (lodFade.y === 0 && lodFade.x === 1) skip fade math and discard completely.
  material.opacityNode = Fn(() => {
    If(lodFade.y.greaterThan(0.5), () => {
      const splitDist = place.xz.sub(lodFocus.xy).length();
      const splitT = smoothstep(lodFocus.z, lodFocus.w, splitDist);
      const splitCov = mix(splitT, float(1).sub(splitT), step(0, lodFade.z));
      If(splitCov.lessThan(0.999), () => {
        splitCov.lessThan(orientedScreenDitherThreshold(seed.x, lodFade.z)).discard();
      });
    }).ElseIf(lodFade.x.notEqual(1), () => {
      const timedCov = timedFadeNode(lodFade.x.mul(lodFade.z), lodFade.w);
      If(timedCov.lessThan(0.999), () => {
        timedCov.lessThan(orientedScreenDitherThreshold(seed.x, lodFade.z)).discard();
      });
    });
    If(role.equal(ROLE.mist), () => {
      const threshold = sin(screenCoordinate.x.mul(12.9898).add(screenCoordinate.y.mul(78.233))).mul(43758.5453).fract();
      mistEdge.mul(mistEdge).mul(mistDrift).mul(0.16).lessThan(threshold).discard();
    });
    If(role.equal(ROLE.flame), () => { albedoSample.a.lessThan(0.12).discard(); });
    return mix(float(1), albedoSample.a, flame);
  })();
  // A second tap of the same stones, turned and rescaled, blended by noise (as
  // SettlementPavingMaterial): no two stretches of a street are alike.
  const turned = vec2(st.x.mul(0.8).sub(st.y.mul(0.6)), st.x.mul(0.6).add(st.y.mul(0.8))).mul(0.73).add(vec2(0.37, 0.71));
  // A wall takes the same stones shifted along their course, so the joints still
  // line up but the same block never comes round again every tile.
  const isStone = isRole(ROLE.stone);
  const secondTap = mix(turned, st.add(vec2(0.37, 0)), isStone);
  const stoneMix = smoothstep(-0.28, 0.28, mx_noise_float(place.mul(0.31))).mul(isCobble.add(isStone));
  const sample = mix(laid, texture(atlas.albedo, secondTap).depth(row.x).rgb, stoneMix);
  const surfaceSample = texture(atlas.normal, st).depth(row.y);
  const normalSample = surfaceSample.rgb;
  // Crevices from the normal map: the further a texel tilts, the deeper the joint.
  const crevice = smoothstep(0.97, 0.72, normalSample.z).mul(surface.y);
  const luma = dot(sample, vec3(0.3, 0.55, 0.15));
  // Slightly richer than the scans' flat daylight albedo, and lifted a touch.
  const rich = mix(vec3(luma), sample, townKitShared.saturation).mul(townKitShared.albedoLift).mul(surface.w).max(0);
  const authored = rich.mul(tint.rgb).mul(float(1).sub(crevice.mul(townKitShared.creviceDepth)));

  // Render worn back to the stone beneath, in irregular town-space patches.
  const wearNoise = mx_noise_float(place.mul(0.55));
  const wearMask = isRole(ROLE.plaster).mul(kind.w);
  const wear = smoothstep(0.44, 0.5, wearNoise).mul(wearMask);
  const rim = smoothstep(0.38, 0.44, wearNoise).mul(wearMask);
  const stoneBeneath = texture(atlas.albedo, st.mul(1.3)).depth(kind.z).rgb.mul(0.9);
  let colour = mix(authored, authored.mul(0.8), rim.sub(wear).clamp(0, 1));
  colour = mix(colour, stoneBeneath, wear);

  // Per building: render palette, timber and roof tone.
  const pick = seed.x.mul(RENDER_PALETTE.length - 0.001).floor();
  let renderTint = vec3(...RENDER_PALETTE[0]);
  for (let i = 1; i < RENDER_PALETTE.length; i += 1) {
    renderTint = mix(renderTint, vec3(...RENDER_PALETTE[i]), float(1).sub(clamp(pick.sub(i).abs(), 0, 1)));
  }
  const houseTint = mix(vec3(1), renderTint, isRole(ROLE.plaster))
    .mul(mix(float(1), mix(float(0.86), float(1.08), seed.y), isRole(ROLE.timber)))
    .mul(mix(float(1), mix(float(0.92), float(1.08), seed.z), isRole(ROLE.roof)))
    // Masons' stone came from more than one bed: each building its own tone.
    .mul(mix(vec3(1), mix(vec3(0.88, 0.86, 0.82), vec3(1.08, 1.05, 1.0), seed.y), isStone));
  // Broad drift so long walls and roofs are never one flat tone.
  const drift = mx_noise_float(place.mul(0.09)).mul(0.08).add(1);
  colour = colour.mul(houseTint).mul(drift).mul(data.x);
  const realismSample = realismRows ? sampleTownKitRealism(realism, realismRows.element(id), place, normalLocal) : null;
  if (realismSample) colour = realismAlbedo(colour, realismSample);

  const up = normalWorld.y;
  // The same weather as SettlementView's houses: moss on ledges and slates, rain runs down faces, warm dust on tops.
  const amount = (key) => [[ROLE.stone, 'stone'], [ROLE.plaster, 'plaster'], [ROLE.timber, 'timber'], [ROLE.roof, 'roof']]
    .reduce((sum, [value, family]) => sum.add(isRole(value).mul(WEATHER_FAMILIES[family][key])), float(0));
  // A ground-floor piece's own origin is its foot, so its height is the wall's;
  // the band is for walls, not the floors and steps at the same height.
  const wall = smoothstep(0.7, 0.3, up.abs());
  const height = mix(float(99), positionGeometry.y, seed.grounded.mul(wall));
  const weathered = weatherTownLayers(colour, {
    place,
    up,
    height,
    family: { moss: amount('moss'), streaks: amount('streaks'), damp: amount('damp'), dust: amount('dust'), cracks: amount('cracks'), wash: amount('wash') },
    crevice,
    gathered: buildingGathered(seed, gathered),
  });
  // Snow first decided, as it flattens the relief the moss then grows on; the
  // geometric normal, so slates' and stones' bumps do not speckle the cap.
  const coatSettings = surfaceCoatings();
  const thin = float(1).sub(snow).mul(THIN_LIFT);
  const hold = normalWorldGeometry.y.add(wearNoise.mul(0.12));
  const snowCover = smoothstep(thin.add(0.38), thin.add(0.72), hold).mul(smoothstep(0, 0.12, snow)).mul(kind.y);
  const strength = surface.x.mul(townKitShared.reliefScale).mul(float(1).sub(snowCover.mul(0.7)));
  const hostNormal = normalMap(normalSample, vec2(strength));
  const reliefNormal = realismSample ? realismNormal(hostNormal, realismSample) : hostNormal;
  const hostRoughness = row.z.mul(surfaceSample.a);
  const dryRoughness = realismSample ? realismRoughness(hostRoughness, realismSample) : hostRoughness;
  // A grounded wall's foot meets its ground as SettlementView's houses do: soil, and the
  // paving's light (WSC); only vertices near a grounded foot fetch the WSC.
  const footing = groundTownFoundation({ color: weathered.color, roughness: dryRoughness }, { height });
  const mossLayer = mossCoat({ ...weathered.moss, settings: coatSettings });
  const mossed = blendCoat({ color: footing.color, roughness: footing.roughness, normal: reliefNormal }, {
    color: mossLayer.color,
    roughness: mossLayer.roughness ?? footing.roughness,
    normal: mossLayer.normal(reliefNormal),
  }, weathered.moss.mask);
  publishCoatCoverage(material, { moss: weathered.moss.mask });
  colour = mossed.color;
  // Setts as SettlementView's streets are: trodden grime that also hides the tile repeat.
  colour = mix(colour, treadPaving(colour, place.xz), isRole(ROLE.paving).add(isCobble));
  const wetAmount = (key) => [[ROLE.stone, 'stone'], [ROLE.plaster, 'plaster'], [ROLE.timber, 'timber'],
    [ROLE.roof, 'roof'], [ROLE.paving, 'stone'], [ROLE.cobble, 'stone']]
    .reduce((sum, [value, family]) => sum.add(isRole(value).mul(TOWN_WET_FAMILIES[family][key])), float(0));
  const wet = wetTownSurface(colour, mossed.roughness, up, {
    wetness: wetAmount('wetness'), darkening: wetAmount('darkening'), roughness: wetAmount('roughness'),
  });
  const snowLayer = snowCoat(place, normalLocal, snowCover, coatSettings);
  const snowRoughness = coatSettings.snow.enabled ? coatSettings.snow.roughness : PLAIN_SNOW_ROUGHNESS;
  const snowed = blendCoat({ color: wet.color, roughness: wet.roughness, metalness: row.w, normal: mossed.normal }, {
    color: SNOW.mul(data.x.mul(0.3).add(0.7)).mul(snowLayer?.tint ?? vec3(1)),
    roughness: float(snowRoughness).add(snowLayer?.roughness ?? 0),
    metalness: float(0),
    normal: snowLayer?.normal(),
  }, snowCover);
  publishCoatCoverage(material, { snow: snowCover });
  colour = snowed.color;

  material.colorNode = vec4(colour, 1);
  material.normalNode = snowed.normal;
  const roughness = snowed.roughness.add(wear.mul(0.05)).add(crevice.mul(0.08));
  const hostDetail = normalSample.mul(2).sub(1).mul(vec3(strength, strength, 1));
  material.roughnessNode = filterSpecularRoughness(roughness, realismSample ? realismFilterDetail(hostDetail, realismSample) : hostDetail);
  if (realismSample) material.aoNode = realismSample.occlusion;
  material.metalnessNode = snowed.metalness;
  const flameHeartBoost = vec3(1.0, 0.88, 0.56).mul(smoothstep(0.42, 0.92, luma).mul(0.42).mul(flame));
  const selfEmissive = sample.mul(tint.rgb).add(flameHeartBoost).mul(tint.w).mul(mix(float(1), flicker, flame));
  const shadeEmissive = footing.groundLight(buildingShadeEmission(colour, { snowCover }), colour).mul(float(1).sub(flame));
  material.emissiveNode = selfEmissive.add(shadeEmissive);
  applySunGapOutdoorSolid(material, 'townKit');
  return material;
}

/** Writes a look's table values into a town material (no recompilation). */
export function writeLook(material, atlas, look) {
  const { layers, tints, kinds, relief, snow, gathered, realism, realismRows } = material.userData.townKit;
  const stoneLayer = atlas.albedoLayer('M_stone');
  for (const row of atlas.rows) {
    const surface = surfaceOf(row.name);
    const role = surface.role;
    const swap = look.swaps[row.name] ? atlas.row(look.swaps[row.name]) : null;
    const source = swap ?? row;
    const tint = look.tints[row.name] ?? [1, 1, 1];
    const base = role === ROLE.banner ? [1, 1, 1] : source.color;
    layers.array[row.index].set(source.albedoLayer, source.normalLayer, source.roughness, source.metalness);
    tints.array[row.index].set(base[0] * tint[0], base[1] * tint[1], base[2] * tint[2], row.emissive);
    const snowy = role === ROLE.stone || role === ROLE.timber || role === ROLE.roof ? 1 : 0;
    kinds.array[row.index].set(role, snowy, stoneLayer, role === ROLE.plaster ? look.wear : 0);
    const shaped = surfaceOf(source.name);
    relief.array[row.index].set(shaped.normal, shaped.cavity, shaped.parallax, shaped.gain);
    if (realismRows) realismRows.array[row.index].set(...realism.rowFor(source.name));
  }
  snow.value = look.snow;
  gathered.value.set(...(look.gathered ?? NEUTRAL_CHARACTER));
}
