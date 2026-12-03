import {
  Fn,
  If,
  abs,
  clamp,
  dFdx,
  dFdy,
  dot,
  float,
  floor,
  fract,
  max,
  mix,
  oneMinus,
  pow,
  select,
  sin,
  smoothstep,
  sqrt,
  texture,
  vec2,
  vec3,
} from 'three/tsl';
import { createTerrainOrientedMicroDetail } from './TerrainMaterialMicroDetailNodes.js';

const HASH_VECTOR_A = Object.freeze([127.1, 311.7]);
const HASH_VECTOR_B = Object.freeze([269.5, 183.3]);
const HASH_SCALE = 43758.5453;
const SQRT_THREE_OVER_TWO = Math.sqrt(3) * 0.5;
const TRIANGLE_SKEW = 0.5;
const MIN_DETAIL_MULTIPLIER = 0.65;
const MAX_DETAIL_MULTIPLIER = 1.35;
const MAX_SECONDARY_BLEND = 0.5;
const SECONDARY_FADE_WIDTH = 0.18;
const MIN_PAIR_WEIGHT = 0.0001;

/*
 * Shader size. TSL emits `select()` as an if/else and builds each branch's
 * inputs inside that branch, so a sub-graph read by both branches is written out
 * twice — and these selects nest (a four-way rotation and a mirror inside every
 * atlas tap, top against side projection outside them). Left alone, the eight
 * atlas taps here came out as 287 in the terrain's fragment shader: 3.2 MB of
 * WGSL per terrain variant, most of the world's shader compile at boot. Every
 * value a select reads twice is therefore taken into a variable first, inside
 * one `Fn`, so a branch reads a name instead of re-emitting the graph.
 */

const stochasticHash2Fn = Fn(([cell, vx, vy, offset]) => {
  return fract(
    sin(dot(cell.add(vec2(offset, offset.mul(0.618))), vec2(vx, vy)))
      .mul(HASH_SCALE),
  );
}).setLayout({
  name: 'terrainStochasticHash2',
  type: 'float',
  inputs: [
    { name: 'cell', type: 'vec2' },
    { name: 'vx', type: 'float' },
    { name: 'vy', type: 'float' },
    { name: 'offset', type: 'float' },
  ],
});

function hash2(cell, vector, offset = 0) {
  return stochasticHash2Fn(cell, float(vector[0]), float(vector[1]), float(offset));
}

const rotateQuarterTurnsAndMirror = Fn(([uvNode, transformHash, mirror]) => {
  const quarter = floor(transformHash.mul(4)).toVar();
  const rotated = select(
    quarter.lessThan(1),
    uvNode,
    select(
      quarter.lessThan(2),
      vec2(uvNode.y, uvNode.x.negate()),
      select(
        quarter.lessThan(3),
        uvNode.negate(),
        vec2(uvNode.y.negate(), uvNode.x),
      ),
    ),
  ).toVar();
  return select(
    mirror,
    vec2(rotated.x.negate(), rotated.y),
    rotated,
  );
}).setLayout({
  name: 'terrainRotateMirror',
  type: 'vec2',
  inputs: [
    { name: 'uvNode', type: 'vec2' },
    { name: 'transformHash', type: 'float' },
    { name: 'mirror', type: 'bool' },
  ],
});

function sampleVariant(atlas, baseUv, baseGrad, vertex, familyIndex, variantsPerFamily, scaleJitter) {
  vertex = vertex.toVar();
  const variantHash = hash2(vertex, HASH_VECTOR_A);
  const transformHash = hash2(vertex, HASH_VECTOR_B, 13.7).toVar();
  const mirrorHash = hash2(vertex, HASH_VECTOR_A, 29.3);
  const shiftX = hash2(vertex, HASH_VECTOR_B, 41.1);
  const shiftY = hash2(vertex, HASH_VECTOR_A, 57.9);
  const scaleHash = hash2(vertex, HASH_VECTOR_B, 71.3);
  const variant = floor(variantHash.mul(variantsPerFamily));
  const layer = familyIndex.mul(variantsPerFamily).add(variant);
  const scale = mix(float(1 - scaleJitter), float(1 + scaleJitter), scaleHash).toVar();
  const mirror = mirrorHash.greaterThan(0.5).toVar();
  const sampleUv = rotateQuarterTurnsAndMirror(baseUv.mul(scale).add(vec2(shiftX, shiftY)), transformHash, mirror);
  if (baseGrad) {
    const gradX = rotateQuarterTurnsAndMirror(baseGrad[0].mul(scale), transformHash, mirror);
    const gradY = rotateQuarterTurnsAndMirror(baseGrad[1].mul(scale), transformHash, mirror);
    return texture(atlas, sampleUv).grad(gradX, gradY).depth(layer).rgb;
  }
  return texture(atlas, sampleUv).depth(layer).rgb;
}

function stochasticTriSample({
  atlas,
  planarMeters,
  baseUv,
  baseGrad,
  mesoScaleMeters,
  variantCellMeters,
  familyIndex,
  variantsPerFamily,
  scaleJitter,
  contrastPreservation,
}) {
  const resolvedBaseUv = baseUv ?? planarMeters.div(mesoScaleMeters);
  const grid = planarMeters.div(variantCellMeters);
  const skewed = vec2(
    grid.x.add(grid.y.mul(TRIANGLE_SKEW)),
    grid.y.mul(SQRT_THREE_OVER_TWO),
  );
  const cell = floor(skewed).toVar();
  const local = fract(skewed).toVar();
  const sum = local.x.add(local.y).toVar();
  const upper = sum.greaterThan(1);
  const vertex0 = select(upper, cell.add(vec2(1, 1)), cell);
  const vertex1 = cell.add(vec2(1, 0));
  const vertex2 = cell.add(vec2(0, 1));
  const weight0 = select(upper, sum.sub(1), oneMinus(sum));
  const weight1 = select(upper, oneMinus(local.y), local.x);
  const weight2 = select(upper, oneMinus(local.x), local.y);

  const blended = sampleVariant(
    atlas, resolvedBaseUv, baseGrad, vertex0, familyIndex, variantsPerFamily, scaleJitter,
  ).mul(weight0)
    .add(sampleVariant(
      atlas, resolvedBaseUv, baseGrad, vertex1, familyIndex, variantsPerFamily, scaleJitter,
    ).mul(weight1))
    .add(sampleVariant(
      atlas, resolvedBaseUv, baseGrad, vertex2, familyIndex, variantsPerFamily, scaleJitter,
    ).mul(weight2));
  const weightLength = max(
    sqrt(weight0.mul(weight0).add(weight1.mul(weight1)).add(weight2.mul(weight2))),
    0.58,
  );
  const restored = clamp(
    vec3(0.5).add(blended.sub(0.5).div(weightLength)),
    vec3(0),
    vec3(1),
  );
  return mix(blended, restored, contrastPreservation);
}

function stochasticSingleSample({
  atlas,
  planarMeters,
  baseUv,
  baseGrad,
  mesoScaleMeters,
  variantCellMeters,
  familyIndex,
  variantsPerFamily,
  scaleJitter,
}) {
  const resolvedBaseUv = baseUv ?? planarMeters.div(mesoScaleMeters);
  const cell = floor(planarMeters.div(variantCellMeters));
  return sampleVariant(atlas, resolvedBaseUv, baseGrad, cell, familyIndex, variantsPerFamily, scaleJitter);
}

function topTwoFamilies(weights) {
  const grassWinsDirt = weights.r.greaterThan(weights.g);
  const groundTopWeight = select(grassWinsDirt, weights.r, weights.g);
  const groundTopIndex = select(grassWinsDirt, float(0), float(1));
  const groundRunnerWeight = select(grassWinsDirt, weights.g, weights.r);
  const groundRunnerIndex = select(grassWinsDirt, float(1), float(0));

  const rockWinsSnow = weights.b.greaterThan(weights.a);
  const coldTopWeight = select(rockWinsSnow, weights.b, weights.a);
  const coldTopIndex = select(rockWinsSnow, float(2), float(3));
  const coldRunnerWeight = select(rockWinsSnow, weights.a, weights.b);
  const coldRunnerIndex = select(rockWinsSnow, float(3), float(2));

  const groundWins = groundTopWeight.greaterThan(coldTopWeight);
  const primaryWeight = select(groundWins, groundTopWeight, coldTopWeight);
  const primaryIndex = select(groundWins, groundTopIndex, coldTopIndex);
  const winnerRunnerWeight = select(groundWins, groundRunnerWeight, coldRunnerWeight);
  const winnerRunnerIndex = select(groundWins, groundRunnerIndex, coldRunnerIndex);
  const loserTopWeight = select(groundWins, coldTopWeight, groundTopWeight);
  const loserTopIndex = select(groundWins, coldTopIndex, groundTopIndex);
  const winnerRunnerWins = winnerRunnerWeight.greaterThan(loserTopWeight);

  return {
    primaryIndex,
    primaryWeight,
    secondaryIndex: select(winnerRunnerWins, winnerRunnerIndex, loserTopIndex),
    secondaryWeight: select(winnerRunnerWins, winnerRunnerWeight, loserTopWeight),
  };
}

function projectedDetail({
  atlas,
  planarMeters,
  baseUv,
  baseGrad,
  micro,
  familyIndex,
  families,
  microVisibility,
  secondary = false,
}) {
  const sampleOptions = {
    atlas,
    planarMeters,
    baseUv,
    baseGrad,
    mesoScaleMeters: families.mesoScaleMeters,
    variantCellMeters: families.variantCellMeters,
    familyIndex,
    variantsPerFamily: families.variantsPerFamily,
    scaleJitter: families.scaleJitter,
    contrastPreservation: families.contrastPreservation,
  };
  const sample = secondary
    ? stochasticSingleSample(sampleOptions)
    : stochasticTriSample(sampleOptions);
  const meso = sample.sub(0.5).mul(families.mesoStrength * 2);
  const resolvedMicro = micro ?? createTerrainOrientedMicroDetail({
    planarMeters,
    scaleMeters: families.microScaleMeters,
    strength: families.microStrength,
    visibility: microVisibility,
  });
  return clamp(
    vec3(1).add(meso).add(vec3(resolvedMicro)),
    vec3(MIN_DETAIL_MULTIPLIER),
    vec3(MAX_DETAIL_MULTIPLIER),
  );
}

function secondaryBlend(pair, families) {
  const pairWeight = max(pair.primaryWeight.add(pair.secondaryWeight), MIN_PAIR_WEIGHT);
  const ratio = pair.secondaryWeight.div(pairWeight);
  const visibility = smoothstep(
    families.secondaryMinWeight,
    families.secondaryMinWeight + SECONDARY_FADE_WIDTH,
    pair.secondaryWeight,
  );
  return clamp(
    ratio.mul(families.secondaryBlendStrength).mul(visibility),
    0,
    MAX_SECONDARY_BLEND,
  );
}

export function createTerrainMaterialFamilyMultiplier({
  atlas,
  worldXZ,
  terrainHeight,
  cameraDistance,
  materialWeights,
  terrainShape,
  farNormal,
  wetness,
  canopy,
  families,
  regionalBranches = false,
}) {
  if (!atlas || !families?.enabled) return vec3(1);
  // One `Fn`, so the variables below are declared once (see the note at the top).
  return Fn(() => {
    const pair = topTwoFamilies(materialWeights);
    const blend = secondaryBlend(pair, families);
    const microVisibility = oneMinus(smoothstep(
      families.microFadeStartDistance,
      families.microFadeEndDistance,
      cameraDistance,
    ));
    // Precompute screen-space derivatives and fwidth-based micro detail in
    // uniform control flow so regional If(...) branches remain WGSL-valid.
    const topBaseUv = worldXZ.div(families.mesoScaleMeters).toVar('terrainTopBaseUv');
    const topGrad = regionalBranches
      ? [dFdx(topBaseUv).toVar('terrainTopGradX'), dFdy(topBaseUv).toVar('terrainTopGradY')]
      : null;
    const topMicro = createTerrainOrientedMicroDetail({
      planarMeters: worldXZ,
      scaleMeters: families.microScaleMeters,
      strength: families.microStrength,
      visibility: microVisibility,
    }).toVar('terrainTopMicro');
    const topPrimary = projectedDetail({
      atlas,
      planarMeters: worldXZ,
      baseUv: topBaseUv,
      baseGrad: topGrad,
      micro: topMicro,
      familyIndex: pair.primaryIndex,
      families,
      microVisibility,
    });
    const topDetail = topPrimary.toVar('terrainTopDetail');
    const addTopSecondary = () => {
      const secondary = projectedDetail({
        atlas,
        planarMeters: worldXZ,
        baseUv: topBaseUv,
        baseGrad: topGrad,
        micro: topMicro,
        familyIndex: pair.secondaryIndex,
        families,
        microVisibility,
        secondary: true,
      });
      topDetail.assign(mix(topDetail, secondary, blend));
    };
    if (regionalBranches) If(blend.greaterThan(0), addTopSecondary);
    else addTopSecondary();
    const topVar = topDetail;
    const vertical = terrainHeight.mul(families.projection.verticalScale);
    const sidePlanar = select(
      abs(farNormal.r).greaterThan(abs(farNormal.g)),
      vec2(worldXZ.y, vertical),
      vec2(worldXZ.x, vertical),
    ).toVar('terrainSidePlanar');
    const sideBaseUv = sidePlanar.div(families.mesoScaleMeters).toVar('terrainSideBaseUv');
    const sideGrad = regionalBranches
      ? [dFdx(sideBaseUv).toVar('terrainSideGradX'), dFdy(sideBaseUv).toVar('terrainSideGradY')]
      : null;
    const sideMicro = createTerrainOrientedMicroDetail({
      planarMeters: sidePlanar,
      scaleMeters: families.microScaleMeters,
      strength: families.microStrength,
      visibility: microVisibility,
    }).toVar('terrainSideMicro');
    const slope = terrainShape.r;
    const sideVar = vec3(topVar).toVar('terrainSideDetail');
    const addSide = () => {
      sideVar.assign(projectedDetail({
        atlas,
        planarMeters: sidePlanar,
        baseUv: sideBaseUv,
        baseGrad: sideGrad,
        micro: sideMicro,
        familyIndex: pair.primaryIndex,
        families,
        microVisibility,
      }));
      const addSecondary = () => {
        const secondary = projectedDetail({
          atlas,
          planarMeters: sidePlanar,
          baseUv: sideBaseUv,
          baseGrad: sideGrad,
          micro: sideMicro,
          familyIndex: pair.secondaryIndex,
          families,
          microVisibility,
          secondary: true,
        });
        sideVar.assign(mix(sideVar, secondary, blend));
      };
      if (regionalBranches) If(blend.greaterThan(0), addSecondary);
      else addSecondary();
    };
    if (regionalBranches) If(slope.greaterThanEqual(families.projection.slopeStart), addSide);
    else addSide();
    const projectionBlend = smoothstep(
      families.projection.slopeStart,
      families.projection.slopeFull,
      slope,
    );
    const projected = select(
      slope.lessThan(families.projection.slopeStart),
      topVar,
      select(
        slope.greaterThan(families.projection.slopeFull),
        sideVar,
        mix(topVar, sideVar, projectionBlend),
      ),
    );
    const environmentScale = mix(float(1), float(families.environment.wetDetailScale), wetness)
      .mul(mix(float(1), float(families.environment.canopyDetailScale), canopy));
    const pairConfidence = clamp(pair.primaryWeight.add(pair.secondaryWeight), 0, 1);
    const confidenceScale = pow(pairConfidence, families.dominantFadePower);
    const strength = confidenceScale.mul(environmentScale).mul(families.strength);
    return mix(vec3(1), projected, strength);
  })();
}
