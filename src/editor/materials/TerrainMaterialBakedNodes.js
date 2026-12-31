import { applyBakedSoilPigment, shadedSoil } from './TerrainBakedSoilPigment.js';
import { createTerrainSubstrateNodes } from './TerrainSubstrateNodes.js';
import * as THREE from 'three/webgpu';
import { decodeFarNormal } from './TerrainMaterialBakeGpu.js';
import { terrainMaterialAnalysisChannels } from './TerrainMaterialAnalysisTexture.js';
import {
  Fn,
  bool,
  clamp,
  faceDirection,
  float,
  max,
  mix,
  normalViewGeometry,
  oneMinus,
  select,
  smoothstep,
  texture,
  uniformArray,
  vec3,
} from 'three/tsl';
import { createTerrainMaterialFamilyMultiplier } from './TerrainMaterialStochasticNodes.js';
import { applyTerrainWorldNoiseColor, createTerrainWorldNoiseShaping } from './TerrainMaterialWorldNoiseNodes.js';
import { bilinearLoad } from './TerrainSlotBindings.js';
import { createTerrainMaterialGenome } from './TerrainMaterialGenomeNodes.js';
import { createTerrainTransitionState } from './TerrainTransitionNodes.js';
import { withStormSnow } from './TerrainStormSnowNodes.js';
import { stormSandDrift, stormSandFieldSample, withFreshSandColor, withStormSand } from './TerrainStormSandNodes.js';
import {
  applyTerrainMaterialFeatureColor,
  createTerrainMaterialFeatureState,
} from './TerrainMaterialFeatureResponseNodes.js';
import { createTerrainSurfaceNormal } from './TerrainMaterialSurfaceGradientNodes.js';
import { applyTerrainMicrogeometryNormal } from './TerrainMicrogeometryNodes.js';
import {
  applyTerrainWeatheringColor,
  createTerrainWeatheringState,
} from './TerrainMaterialWeatheringNodes.js';
import { TERRAIN_SURFACE_CONSTANTS } from '../stylized/worldSurfaceContext/TerrainSurfaceEvaluator.js';

/** Share of a fully snowed point's pigment the bake leaves out. */
const {
  SNOW_ALBEDO_PURITY,
  ALPINE_ROCK_HEIGHT,
  ALPINE_ROCK_PURITY,
} = TERRAIN_SURFACE_CONSTANTS;

const MIN_WEIGHT_SUM = 0.0001;
const DEBUG_CURVATURE_SCALE = 8;
const PUBLISHED_BLEND_THRESHOLD = 0.999;

function colorNode(value) {
  const color = new THREE.Color(value);
  return vec3(color.r, color.g, color.b);
}

function normalizedWeights(textureNode) {
  const total = max(
    textureNode.r.add(textureNode.g).add(textureNode.b).add(textureNode.a),
    MIN_WEIGHT_SUM,
  );
  return textureNode.div(total);
}

function sampleBakeTextures(gpuState, chunkUv) {
  // Bake texels are edge-aligned (TerrainMaterialBakeCpu): texel 0 and resolution - 1
  // lie on the chunk edges, so neighbouring chunks meet at a shared value.
  const resolution = gpuState.resolution;
  const terrainUv = resolution > 1 ? chunkUv.mul((resolution - 1) / resolution).add(0.5 / resolution) : chunkUv;
  // A shared material samples each drawn slot's own bake (TerrainSlotBindings).
  const sample = (name) => (gpuState.sampleTexture
    ? gpuState.sampleTexture(name, terrainUv)
    : texture(gpuState.textures[name], terrainUv));
  // The macro tint is the smoothest bake, so it is read without a sampler: the
  // terrain's fragment stage has used all 16 (TerrainSlotBindings.loadTexture).
  const load = (name) => terrainMaterialAnalysisChannels((gpuState.loadTexture
    ? gpuState.loadTexture(name, terrainUv)
    : bilinearLoad(gpuState.textures[name], terrainUv)),name);
  return {
    macroTint: load('macroTint'),
    terrainShape: load('terrainShape'),
    materialWeights: load('materialWeights'),
    wetnessShoreline: load('wetnessShoreline'),
    farColor: sample('farColor'),
    farNormal: decodeFarNormal(sample('farNormal')),
    canopyWater: load('canopyWater'),
  };
}

function weightedFamilyProperty(weights, profiles, property) {
  return weights.r.mul(profiles.grass[property])
    .add(weights.g.mul(profiles.dirt[property]))
    .add(weights.b.mul(profiles.rock[property]))
    .add(weights.a.mul(profiles.snow[property]));
}

function materialRoughness(weights, wetness, profiles) {
  const dry = weightedFamilyProperty(weights, profiles, 'roughness');
  const wet = weightedFamilyProperty(weights, profiles, 'wetRoughness');
  return clamp(mix(dry, wet, wetness), 0, 1);
}

function debugColor({ view, samples }) {
  switch (view) {
    case 'macroTint':
      return samples.macroTint.rgb;
    case 'terrainShape': {
      const slope = clamp(samples.terrainShape.r, 0, 1);
      const curvature = clamp(
        samples.terrainShape.g.mul(DEBUG_CURVATURE_SCALE).mul(0.5).add(0.5),
        0,
        1,
      );
      return vec3(slope, curvature, 0);
    }
    case 'materialWeights':
      return vec3(
        samples.materialWeights.r,
        samples.materialWeights.g,
        max(samples.materialWeights.b, samples.materialWeights.a),
      );
    case 'wetnessShoreline':
      return vec3(samples.wetnessShoreline.r, samples.wetnessShoreline.g, 0);
    case 'farColor':
      return samples.farColor.rgb;
    case 'farNormal':
      return vec3(
        samples.farNormal.r.mul(0.5).add(0.5),
        samples.farNormal.g.mul(0.5).add(0.5),
        0.5,
      );
    case 'canopyWater':
      return vec3(samples.canopyWater.r, samples.canopyWater.g, 0);
    default:
      return null;
  }
}

export function createTerrainMaterialBakedSurface({
  terrainUv,
  tileColor,
  tileId = float(-1),
  heightShade,
  cameraDistance,
  proceduralColor,
  worldXZ,
  terrainHeight,
  familyAtlas,
  gpuState,
  stylizedConfig,
  pathMask = float(0),
  localXZ = null,
  transitionPatterns = null,
  grassColorOverride = null,
  /** { macro, meso, micro } world-noise taps from the family atlas, or null. */
  worldNoise = null,
  /**
   * The bake's grass/dirt weights (vec4) and canopy as the shader can estimate
   * them before the bake publishes, so an unbaked chunk takes the same substrate
   * and world-noise grading as its baked neighbours. Null keeps the plain
   * procedural fallback.
   */
  fallbackWeights = null,
  fallbackCanopy = float(0),
  soil = null,
}) {
  const materialBake = stylizedConfig.materialBake;
  const render = materialBake.render;
  const families = materialBake.families;
  const fallbackRoughness = float(render.fallbackRoughness);
  const fallbackSnow = fallbackGroundSnow(tileId, stylizedConfig);
  if (!gpuState) {
    if (soil) proceduralColor = shadedSoil(proceduralColor, { ...soil, snow: fallbackSnow }, heightShade, 'terrain');
    return { color: proceduralColor, roughness: fallbackRoughness, normal: null };
  }

  const samples = sampleBakeTextures(gpuState, terrainUv);
  const rawWeights = normalizedWeights(samples.materialWeights);
  const transitions = createTerrainTransitionState({
    weights: rawWeights,
    shoreline: samples.wetnessShoreline.g,
    path: pathMask,
    cameraDistance,
    patterns: transitionPatterns,
    localXZ,
    settings: families.transitions,
  });
  // A sandstorm's windblown sand on desert ground, then storm snow over it; one shared field fetch.
  const arid = stylizedConfig.biomeLooks?.arid;
  const field = stormSandFieldSample(arid);
  const sandDrift = field ? stormSandDrift(samples, tileId, arid, field) : null;
  const weights = withStormSnow(withStormSand(transitions.weights, sandDrift), samples, field);
  // The snow a storm laid beyond the bake's own (0 in clear weather, so nothing below changes then).
  const stormSnow = weights.a.sub(transitions.weights.a).max(0);
  const bakeReady = gpuState.ready.greaterThan(0.5);
  // Multiply/mix by a 0/1 factor instead of branching with select(bakeReady, weights, 0):
  // TSL emits select() as an if/else and would otherwise emit all 4-tap bilinear bake loads
  // inside the first if(bakeReady) block and then re-emit them a second time at top level.
  const bakeReadyFactor = select(bakeReady, float(1), float(0)).toVar();
  if (soil) {
    // Unpublished slots can still hold a previous page's masks.
    soil = {
      ...soil,
      rock: rawWeights.b.mul(bakeReadyFactor),
      snow: mix(fallbackSnow ?? float(0), rawWeights.a.add(stormSnow), bakeReadyFactor),
      water: max(samples.canopyWater.g, samples.wetnessShoreline.g).mul(bakeReadyFactor),
    };
    proceduralColor = shadedSoil(proceduralColor, soil, heightShade, 'terrain');
  }
  const genome = createTerrainMaterialGenome({
    worldXZ,
    biomeColor: tileColor,
    genomes: families.genomes,
  });
  const featureState = createTerrainMaterialFeatureState({
    worldXZ,
    localXZ,
    // Feature lattices exist only on pattern sets built with the features.
    patterns: transitionPatterns?.frames?.crackPlates ? transitionPatterns : null,
    materialWeights: weights,
    terrainShape: samples.terrainShape,
    wetness: samples.wetnessShoreline.r,
    canopy: samples.canopyWater.r,
    shoreline: samples.wetnessShoreline.g,
    cameraDistance,
    features: families.features,
    crackEligibility: tileId.equal(1).or(tileId.equal(2)).select(float(0), float(1)),
  });
  const weatheringState = createTerrainWeatheringState({
    terrainShape: samples.terrainShape,
    wetness: samples.wetnessShoreline.r,
    canopy: samples.canopyWater.r,
    shoreline: samples.wetnessShoreline.g,
    cameraDistance,
    weathering: families.weathering,
  });
  const noiseShaping = createTerrainWorldNoiseShaping({
    noise: worldNoise, weights, cameraDistance, config: families.worldNoise,
  });
  const substrate = createTerrainSubstrateNodes({tileId,canopy:samples.canopyWater.r,
    wetness:samples.wetnessShoreline.r,shoreline:samples.wetnessShoreline.g,profiles:families.substrates});
  const roughness = clamp(
    materialRoughness(weights, samples.wetnessShoreline.r, families.profiles)
      .add(weights.g.mul(substrate.roughness.sub(float(families.profiles.dirt.roughness)
        .add(samples.wetnessShoreline.r.mul(families.profiles.dirt.wetRoughness-families.profiles.dirt.roughness)))))
      .add(genome.roughnessOffset)
      .add(featureState.roughnessOffset)
      .add(weatheringState.roughnessOffset)
      .add(noiseShaping?.roughnessOffset ?? float(0)),
    0,
    1,
  );
  // Taken into a variable before the selects, as the colour is (assembleBakedColor).
  const readyRoughness = Fn(() => {
    const surfaceRoughness = roughness.toVar();
    const publishedRoughness = select(
      gpuState.blend.greaterThan(PUBLISHED_BLEND_THRESHOLD),
      surfaceRoughness,
      mix(fallbackRoughness, surfaceRoughness, gpuState.blend),
    ).toVar();
    return select(
      gpuState.ready.greaterThan(0.5),
      publishedRoughness,
      fallbackRoughness,
    );
  })();

  const requestedDebugColor = debugColor({
    view: materialBake.debug.view,
    samples,
  });
  if (requestedDebugColor) {
    return {
      color: select(gpuState.ready.greaterThan(0.5), requestedDebugColor, proceduralColor),
      roughness: readyRoughness,
      normal: normalViewGeometry.mul(faceDirection),
    };
  }

  const grassColor = grassColorOverride ?? mix(
    tileColor,
    colorNode(stylizedConfig.color.bottom).mul(stylizedConfig.color.brightness),
    render.grassTintStrength,
  );
  const dirtColor = colorNode(stylizedConfig.dirt.color);
  // Where rock is the mountains' own: up high, and at any height in crag biomes (biome-looks
  // `crags`), which are bare: their low cliffs took the soil's tint and read as sand banks.
  const craggyIds = [...(stylizedConfig.biomeLooks?.crags ?? [])].flatMap((flag, id) => (flag ? [id] : []));
  const craggy = craggyIds.reduce((any, id) => any.or(tileId.equal(id)), bool(false));
  const alpine = craggy.select(float(1), smoothstep(ALPINE_ROCK_HEIGHT, ALPINE_ROCK_HEIGHT + 200, terrainHeight));
  const alpineRock = colorNode(render.rockColor);
  const rockColor = mix(colorNode(render.lowlandRockColor ?? render.rockColor), alpineRock, alpine);
  const snowColor = colorNode(render.snowColor);
  let midColor = grassColor.mul(weights.r)
    .add(dirtColor.mul(weights.g))
    .add(rockColor.mul(weights.b))
    .add(snowColor.mul(weights.a));

  const sampledFamilyMultiplier = createTerrainMaterialFamilyMultiplier({
    atlas: familyAtlas?.texture ?? null,
    worldXZ,
    terrainHeight,
    cameraDistance,
    materialWeights: weights,
    terrainShape: samples.terrainShape,
    farNormal: samples.farNormal,
    wetness: samples.wetnessShoreline.r,
    canopy: samples.canopyWater.r,
    families,
    regionalBranches: stylizedConfig.enhancements?.regionalTerrainProfiles === true,
  });
  const familyMultiplier = vec3(1).add(
    sampledFamilyMultiplier.sub(1).mul(genome.detailScale),
  );
  // The family atlas is reflectance, not a height map. Differentiating it
  // turns pigment/variant boundaries (and quantized canonical coordinates on
  // imported maps) into little raised plates. Only physical feature relief
  // contributes to the normal; its slot-local pattern remains precise there.
  const detailHeight = featureState.heightOffset;
  const normalVisibility = oneMinus(smoothstep(
    families.normalFadeStartDistance,
    families.normalFadeEndDistance,
    cameraDistance,
  ));
  const baseSurfaceNormal = createTerrainSurfaceNormal({
    encodedNormal: samples.farNormal,
    detailHeight,
    detailStrength: normalVisibility.mul(families.normalStrength),
  });
  const surfaceNormal = applyTerrainMicrogeometryNormal({
    surfaceNormal: baseSurfaceNormal,
    worldXZ,
    materialWeights: weights,
    pathMask,
    waterMask: samples.canopyWater.g,
    cameraDistance,
  });
  const readyNormal = select(
    gpuState.ready.greaterThan(0.5),
    surfaceNormal,
    // This normal also feeds snow color/roughness and emission. normalView
    // would ask those passes for the material's completed normal, recursing
    // through the snow normal that is being built from this fallback.
    normalViewGeometry.mul(faceDirection),
  );
  const macroMultiplier = clamp(samples.macroTint.rgb.mul(2), vec3(0.65), vec3(1.35));
  midColor = substrate.applyColor(midColor,weights.g,pathMask);
  midColor = midColor
    .mul(familyMultiplier)
    .mul(macroMultiplier)
    .mul(genome.colorMultiplier);
  midColor = applyTerrainMaterialFeatureColor(midColor, featureState, families.features);
  midColor = applyTerrainWeatheringColor(midColor, weatheringState);
  midColor = applyTerrainWorldNoiseColor(midColor, noiseShaping);
  midColor = mix(
    midColor,
    colorNode(render.shorelineColor),
    transitions.shoreline.mul(render.shorelineStrength),
  );
  midColor = mix(
    midColor,
    colorNode(stylizedConfig.trees?.forestFloor?.groundCoreColor ?? '#273c25'),
    samples.canopyWater.r
      .mul(render.canopyStrength)
      .mul(oneMinus(weights.g)),
  );
  midColor = applyBakedSoilPigment(midColor, {
    weights, canopy: samples.canopyWater.r, forestFloor: stylizedConfig.trees?.forestFloor, soil,
  });
  const wetShade = float(1).sub(samples.wetnessShoreline.r.mul(render.wetDarkening));
  midColor = midColor.mul(wetShade).mul(heightShade);
  // Macro tint, family atlas and lichen are ground pigment: on snow they read as dirty concrete.
  // Storm snow is fresh: it buries the forest floor's tint outright.
  midColor = mix(midColor, snowColor.mul(heightShade), weights.a.mul(SNOW_ALBEDO_PURITY).add(stormSnow.mul(1 - SNOW_ALBEDO_PURITY)));
  // High rock is bare: lichen and the macro tint turned alpine faces mossy green.
  midColor = mix(midColor, rockColor.mul(heightShade), weights.b.mul(alpine).mul(ALPINE_ROCK_PURITY));

  const nearMacro =mix(vec3(1), macroMultiplier, render.nearMacroStrength);
  const nearFamily = mix(vec3(1), familyMultiplier, families.nearStrength);
  let nearProcedural = substrate.applyColor(proceduralColor,weights.g,pathMask)
    .mul(genome.colorMultiplier)
    .mul(nearMacro)
    .mul(nearFamily)
    .mul(float(1).sub(
      samples.wetnessShoreline.r.mul(render.wetDarkening * render.nearWetnessScale),
    ));
  nearProcedural = applyTerrainMaterialFeatureColor(
    nearProcedural,
    featureState,
    families.features,
  );
  nearProcedural = applyTerrainWeatheringColor(nearProcedural, weatheringState);
  nearProcedural = applyTerrainWorldNoiseColor(nearProcedural, noiseShaping);
  // Exposed rock and snow need their own colour at walking distance, rather
  // than being reduced to the turf's detail multiplier. Banks retain some turf.
  const nearMaterialBlend = families.transitions?.enabled
    // Storm snow counts twice: the mid colour already holds it at its weight, so a single
    // count left near ground at weight² (a taiga floor at cover 1 kept ~20 % snow).
    ? max(float(render.nearMaterialBlend), weights.b.add(weights.a).add(stormSnow).add(transitions.shoreline.mul(0.5)).clamp(0, 1))
    : float(render.nearMaterialBlend);
  const nearDetailed = mix(nearProcedural, midColor, nearMaterialBlend);

  const nearBlendEnd = render.nearDistance + render.transitionDistance;
  const farBlendEnd = render.farDistance + render.transitionDistance;
  const nearBlend = smoothstep(render.nearDistance, nearBlendEnd, cameraDistance);
  const farBlend = smoothstep(render.farDistance, farBlendEnd, cameraDistance);

  // The far bake predates the storm: lay its snow there too, or the snow stops at the far band.
  // The stored far colour already includes height and wetness. Shade only the incoming pigment.
  const farBase = soil ? shadedSoil(samples.farColor.rgb, soil,
    heightShade.mul(mix(float(1), wetShade, bakeReadyFactor)), 'terrainFar') : samples.farColor.rgb;
  const farColor = mix(
    applyTerrainWorldNoiseColor(farBase.mul(genome.colorMultiplier), noiseShaping),
    snowColor.mul(heightShade),
    stormSnow,
  );
  const aridCode = samples.macroTint.a;
  const bakedSandShare = aridCode.sub(128 / 255).div(127 / 255).clamp(0, 1);
  const bakedMineralShare = float(128 / 255).sub(aridCode).div(128 / 255).clamp(0, 1);
  return {
    color: withFreshSandColor(assembleBakedColor({
      nearDetailed,
      midColor,
      farColor,
      proceduralColor: unbakedColor({
        proceduralColor: snowedFallback(
          gradedFallback({
            proceduralColor, fallbackWeights, fallbackCanopy, tileId, pathMask, genome,
            worldNoise, cameraDistance, families,
          }),
          snowColor.mul(heightShade),
          fallbackSnow,
        ),
        farColor,
        nearBlend,
        gpuState,
      }),
      cameraDistance,
      render,
      gpuState,
      nearBlend,
      farBlend,
      nearBlendEnd,
      farBlendEnd,
    }), sandDrift),
    roughness: readyRoughness,
    normal: readyNormal,
    /** 0..1 baked rock, for the stone laid over it (TerrainRockDetail.js). */
    rock: weights.b.mul(bakeReadyFactor),
    /** 0..1 baked snow cover, for snow-only shading on top. */
    snow: weights.a.mul(bakeReadyFactor),
    /** 0..1 baked canopy over the ground, which shelters it from rain. */
    canopy: samples.canopyWater.r.mul(bakeReadyFactor),
    wetness: samples.wetnessShoreline.r.mul(bakeReadyFactor),
    /** Baked slope (r, tan) and curvature (g), for the rain's puddles. */
    shape: samples.terrainShape,
    /** Baked open water (g) and shoreline, which take no puddles. */
    water: max(samples.canopyWater.g, samples.wetnessShoreline.g),
    /** Continuous baked arid ecotone shares (macroTint.a), or -1 before bake readiness. */
    sandShare: mix(float(-1), bakedSandShare, bakeReadyFactor),
    mineralShare: mix(float(-1), bakedMineralShare, bakeReadyFactor),
    /** Shared low-frequency world-noise reflectance multiplier (keeps post-bake layers like grassVolume aligned). */
    worldNoiseMultiplier: noiseShaping?.multiplier ?? vec3(1),
  };
}

/**
 * The distance bands and the bake's publish states, as selects over values taken
 * into variables first, inside one `Fn`.
 *
 * TSL emits a select as an if/else and builds each branch's inputs inside it, so
 * a colour read by several branches is written out once per branch — and these
 * selects nest four deep, then twice more on the bake state. With the colours
 * inline, `midColor` (and the family atlas taps inside it) came out about 18
 * times in the terrain's fragment shader. As variables they are emitted once and
 * each branch reads a name.
 */
/**
 * The colour a chunk shows before its bake is ready (or while it fades in or
 * goes stale): the procedural ground, under its biome's ground snow. Without
 * the snow, the unbaked outer ring of resident chunks drew as a flat band of
 * Azgaar's tundra map colour across the snow mountains.
 */
function fallbackGroundSnow(tileId, stylizedConfig) {
  const ground = stylizedConfig.biomeLooks?.snow?.ground;
  if (!ground || !ground.some((value) => value > 0)) return null;
  return uniformArray(Array.from(ground), 'float').element(clamp(tileId, 0, 255).toInt());
}

function snowedFallback(proceduralColor, snowColor, cover) {
  return cover ? mix(proceduralColor, snowColor, cover) : proceduralColor;
}

/**
 * The near procedural ground graded as the baked near colour is (substrate,
 * genome and world noise), on the estimated weights: without it an unbaked
 * chunk kept warm bare dirt beside its baked neighbours' greyer mineral ground.
 */
function gradedFallback({
  proceduralColor, fallbackWeights, fallbackCanopy, tileId, pathMask, genome, worldNoise, cameraDistance, families,
}) {
  if (!fallbackWeights) return proceduralColor;
  const substrate = createTerrainSubstrateNodes({
    tileId, canopy: fallbackCanopy, wetness: float(0), shoreline: float(0), profiles: families.substrates,
  });
  const noiseShaping = createTerrainWorldNoiseShaping({
    noise: worldNoise, weights: fallbackWeights, cameraDistance, config: families.worldNoise,
  });
  return applyTerrainWorldNoiseColor(
    substrate.applyColor(proceduralColor, fallbackWeights.g, pathMask).mul(genome.colorMultiplier),
    noiseShaping,
  );
}

/**
 * Past the near band an unbaked chunk with a provisional far colour
 * (TerrainProvisionalFarColor) draws that, as its baked neighbours draw their
 * baked colour there.
 */
function unbakedColor({ proceduralColor, farColor, nearBlend, gpuState }) {
  if (!gpuState.provisional) return proceduralColor;
  const provisional = select(gpuState.provisional.greaterThan(0.5), float(1), float(0));
  return mix(proceduralColor, farColor, nearBlend.mul(provisional));
}

function assembleBakedColor(inputs) {
  const {
    cameraDistance, render, gpuState, nearBlend, farBlend, nearBlendEnd, farBlendEnd,
  } = inputs;
  return Fn(() => {
    const nearDetailed = inputs.nearDetailed.toVar();
    const midColor = inputs.midColor.toVar();
    const farColor = inputs.farColor.toVar();
    const proceduralColor = inputs.proceduralColor.toVar();
    const bakedColor = select(
      cameraDistance.lessThan(render.nearDistance),
      nearDetailed,
      select(
        cameraDistance.lessThan(nearBlendEnd),
        mix(nearDetailed, midColor, nearBlend),
        select(
          cameraDistance.lessThan(render.farDistance),
          midColor,
          select(
            cameraDistance.lessThan(farBlendEnd),
            mix(midColor, farColor, farBlend),
            farColor,
          ),
        ),
      ),
    ).toVar();
    const readyColor = select(
      gpuState.stale.greaterThan(0.5),
      mix(bakedColor, proceduralColor, render.staleProceduralBlend),
      bakedColor,
    ).toVar();
    const publishedColor = select(
      gpuState.blend.greaterThan(PUBLISHED_BLEND_THRESHOLD),
      readyColor,
      mix(proceduralColor, readyColor, gpuState.blend),
    ).toVar();
    return select(gpuState.ready.greaterThan(0.5), publishedColor, proceduralColor);
  })();
}

export function createTerrainMaterialBakedColor(options) {
  return createTerrainMaterialBakedSurface(options).color;
}
