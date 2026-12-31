import { finish, grass } from '../../../config/VisualFinish.js';
import {
  Fn,
  If,
  attribute,
  cameraPosition,
  clamp,
  cos,
  exp,
  float,
  floor,
  fract,
  max,
  min,
  mix,
  oneMinus,
  positionLocal,
  pow,
  sin,
  smoothstep,
  sqrt,
  texture,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';

import { sampleWorldWindCanonical, windExposure } from '../../weather/wind/worldWindState.js';
import { groundDeformationNode } from '../deformation/groundDeformationNode.js';
import { stylizedDirtMask, stylizedPathWearMask } from '../StylizedNoiseNodes.js';
import { MEADOW_BLADE_SHAPE_TUNING, MEADOW_SHAPE_COUNT } from './meadowGrassShapes.js';
import { MAX_MEADOW_PALETTES } from './meadowPalettes.js';
import { MEADOW_MAX_BODY_BEND } from './meadowInteractionBend.js';
import { meadowBladeArc, meadowBladeDetail, meadowBladeSeeds, meadowRibbonRotation } from './meadowBladeForm.js';
import { meadowSectionFade, meadowSectionOffset, meadowFan } from './meadowSectionNodes.js';
import { meadowBloom } from './meadowSeasons.js';
import { meadowGrowthNodes } from './meadowGrowthNodes.js';
import { meadowBentNormalNode, meadowBladeWorldNormal, meadowCalmNormal } from './meadowBladeNormals.js';
import { meadowTipFlutterNode, meadowWindFrontNodes } from './meadowWindNodes.js';
import { sampleGroundContactAt } from '../groundContact/GroundContactState.js';
import { vegetationResponseEnabled } from '../forest/vegetationResponse.js';

const HALF_PI = Math.PI * 0.5;
const HIDDEN = 1e9;
/** The donor's hash and its guard for a degenerate fold direction. */
/** Donor units per metre, the conversion meadowGrassConfig's defaults were built on. */

/**
 * The instance inputs every meadow stage reads. Each call builds fresh nodes:
 * TSL emits a shared node where it is first built, so one first used inside an
 * `If` would leave every later reader an unassigned variable.
 */
export function meadowInstance(originUniform, { cards = false, clumped = false } = {}) {
  const stem = attribute('instancePosition', 'vec4');
  const publication = attribute('instanceTile', 'vec4');
  const tile = publication.xy;
  const data = attribute('instanceData', 'vec4');
  const stemRotation = attribute('instanceRotation', 'vec2');
  const member = clumped && !cards ? meadowClumpMember(stemRotation) : null;
  // A clump's blade stands off the stem by its offset, turned with the stem's facing.
  const position = member
    ? vec4(stem.x.add(member.offset.x), stem.y, stem.z.add(member.offset.y), stem.w)
    : stem;
  const base = vec3(tile.x.add(position.x), position.y, tile.y.add(position.z));
  // The look code: shape + 3 × (palette + MAX_MEADOW_PALETTES × growth).
  const code = cards ? floor(data.x.div(4)) : floor(data.x);
  const combined = floor(code.div(MEADOW_SHAPE_COUNT));
  const growth = floor(combined.div(MAX_MEADOW_PALETTES));
  const palette = combined.mod(MAX_MEADOW_PALETTES);
  const shape = code.mod(MEADOW_SHAPE_COUNT);
  return {
    base,
    tile,
    revealTime: publication.z,
    revealRank: publication.w,
    local: position.xz,
    canonical: base.xz.add(originUniform),
    strength: position.w,
    rotation: member ? member.rotation : stemRotation,
    // Blades: look code + path mask in the fraction. Cards: look code × 4 +
    // variant; `cell` is the atlas cell, shape × 4 + variant, palette peeled off.
    shape,
    palette,
    growth,
    cell: cards ? shape.mul(4).add(data.x.mod(4)) : float(0),
    path: cards ? float(0) : fract(data.x),
    rank: data.y,
    // Each blade of a clump keeps its own wind phase and variation, so a clump does not sway as one card.
    phase: member ? data.z.add(member.seed.mul(2.7)) : data.z,
    variation: member ? fract(data.w.add(member.seed)) : data.w,
  };
}

/** The clump mode's per-blade tag (meadowGrassGeometry `createClumpTemplate`), turned by the stem's facing. */
function meadowClumpMember(stemRotation) {
  const tag = attribute('clumpBlade', 'vec4');
  const sinStem = stemRotation.x;
  const cosStem = stemRotation.y;
  const offset = vec2(
    tag.x.mul(cosStem).sub(tag.y.mul(sinStem)),
    tag.x.mul(sinStem).add(tag.y.mul(cosStem)),
  );
  const sinTurn = sin(tag.z);
  const cosTurn = cos(tag.z);
  return {
    offset,
    rotation: vec2(sinStem.mul(cosTurn).add(cosStem.mul(sinTurn)), cosStem.mul(cosTurn).sub(sinStem.mul(sinTurn))),
    seed: tag.w,
  };
}

/**
 * Footprint depth under a stem (groundDeformationNode), addressed from the tile's
 * exact whole-metre corner: tile centres sit on whole metres, so rounding the
 * float32 render + origin sum recovers them exactly at planet scale.
 */
export function meadowTrodden(blade, originUniform, tileSize) {
  const half = tileSize / 2;
  const center = blade.tile.add(originUniform).round();
  const corner = vec2(center.x.sub(half), center.y.negate().sub(half));
  return groundDeformationNode(corner, vec2(blade.local.x.add(half), blade.local.y.negate().add(half)));
}

/** The silhouette's half-width factor at height ratio r (meadowGrassShapes.js, in TSL). */
function silhouette(shape, primaryShape, r, taperSeed, seedStem) {
  const t = MEADOW_BLADE_SHAPE_TUNING;
  const sheath = mix(t.sheathWidth, 1, smoothstep(0, t.shoulderHeight, r));
  const slender = sheath.mul(pow(oneMinus(r), mix(float(t.slenderTaperMin), float(t.slenderTaperMax), taperSeed)));
  // Slender-biome tall reed accents read as delicate stalks with fusiform seed heads;
  // wetland primary reeds keep their upright sedge silhouette with varied taper.
  const stalk = mix(float(t.seedHeadStalkBase), float(t.seedHeadStalkTop), r);
  const seedPeak = mix(float(t.seedHeadPeakMin), float(t.seedHeadPeakMax), taperSeed);
  const seedDist = r.sub(seedPeak).div(t.seedHeadSpread);
  const seedHeadBody = exp(seedDist.mul(seedDist).negate())
    .mul(mix(float(t.seedHeadWidthMin), float(t.seedHeadWidthMax), taperSeed));
  const seedTipFade = oneMinus(r.sub(0.90).div(0.10).clamp(0, 1));
  const seedHead = stalk.add(seedHeadBody).mul(seedTipFade.mul(0.8).add(0.2));
  const wetReed = oneMinus(pow(r, mix(float(t.sedgeTaperMin), float(t.sedgeTaperMax), taperSeed)))
    .mul(mix(float(t.sedgeWidthMin), float(t.sedgeWidthMax), taperSeed));
  const reed = primaryShape.lessThan(0.5).select(seedHead, wetReed);

  const broadleafTip = pow(oneMinus(r.mul(0.22)), mix(float(1.05), float(1.38), taperSeed));
  const broadleaf = sqrt(max(float(0), oneMinus(r.mul(r)))).mul(broadleafTip).mul(0.85);

  // Accent-only silhouettes (MEADOW_PLANT_SHAPES): a fine stalked leaf and a supple strap.
  const leafPeak = mix(float(t.fineLeafPeakMin), float(t.fineLeafPeakMax), taperSeed);
  const leafRise = r.div(leafPeak.max(0.05)).clamp(0, 1);
  const leafFall = oneMinus(r).div(oneMinus(leafPeak).max(0.05)).clamp(0, 1);
  const leafBody = pow(leafRise, 0.72)
    .mul(pow(leafFall, t.fineLeafTipPower))
    .mul(mix(float(t.fineLeafWidthMin), float(t.fineLeafWidthMax), taperSeed));
  const petiole = float(t.fineLeafBaseWidth).mul(oneMinus(r));
  const lance = max(petiole, leafBody);

  const strap = oneMinus(pow(r, mix(float(2.2), float(3.6), taperSeed)))
    .mul(mix(float(0.56), float(0.72), taperSeed));
  return shape.lessThan(0.5).select(mix(slender, seedHead, seedStem), shape.lessThan(1.5).select(reed,
    shape.lessThan(2.5).select(broadleaf, shape.lessThan(3.5).select(lance, strap))));
}

/**
 * Stems a band retires across its width, by rank (the donor's `#lodCoverage`).
 * `bands` is a uniformArray of vec4 (end, count, next count, window). A stem
 * ranked in a band's retiring range fades out as the band's phase passes its
 * order, and the survivors widen by the share already retired (capped), so the
 * count drops without the meadow going bald.
 */
function lodCoverage({ bands, retiringBands, bandCount, distance, rank, appearance, ratio }) {
  if (!bandCount) return { coverage: float(1), width: float(1), shrink: float(1) };
  const coverage = float(1).toVar();
  const standing = bands.element(bandCount - 1).z.toVar();
  const targets = attribute('bladeProfile', 'vec4').yzw;
  for (let index = 0; index < bandCount; index += 1) {
    const band = bands.element(index);
    const progress = smoothstep(band.x.sub(band.w), band.x, distance).toVar();
    if (index < 3) ratio.assign(mix(ratio, targets.element(index), progress));
    // A detail-only transition moves blade rings but retires no stems.
    if (retiringBands?.[index] === false) continue;
    const phase = progress.mul(1.2).toVar();
    standing.addAssign(band.y.sub(band.z).mul(float(1.1).sub(phase).clamp(0, 1)));
    If(rank.greaterThanEqual(band.z).and(rank.lessThan(band.y)), () => {
      const order = band.y.sub(rank).div(band.y.sub(band.z).max(1));
      coverage.assign(float(1).sub(smoothstep(order, order.add(0.2), phase)));
    });
  }
  const widen = min(
    mix(float(1), bands.element(0).y.div(standing.max(1)), appearance.lodCompensation),
    max(appearance.lodWidenMax, float(1)),
  );
  return {
    coverage,
    width: mix(float(1), coverage, appearance.lodThinning).mul(widen),
    shrink: mix(coverage, float(1), appearance.lodThinning),
  };
}

/**
 * The player's body pressing the meadow over (grass-test's `#sampleInteractionBlade`).
 * A blade folds in a direction hashed from its own base — stable per blade and
 * scattered across the trail, *not* radial from the body — and stands back up as the
 * stamp decays behind the player. Read from the interaction map's render-space
 * window, so it needs no floating-origin conversion.
 *
 * The donor adds the arc to a unit-local blade of 1.5 units and scales it by the
 * blade's width afterwards; in metres that is exactly `bladeHeight × width`, with the
 * height read in donor units. The arc itself is the donor's, unchanged.
 */
function pressAt(base, map) {
  const windowUv = base.xz.sub(map.center).div(map.worldSize).add(0.5);
  let inside = windowUv.x.greaterThanEqual(0).and(windowUv.x.lessThanEqual(1))
    .and(windowUv.y.greaterThanEqual(0)).and(windowUv.y.lessThanEqual(1));
  // The spell map is read only while a spell has ink in it.
  if (map.active) inside = inside.and(map.active.greaterThan(0));
  const press = float(0).toVar();
  If(inside, () => {
    press.assign(texture(map.texture, windowUv.clamp(0, 1)).r);
  });
  return press;
}

function foldUnderBody(blade, local, ribbon, height, ratio, uniforms, interaction) {
  const contact = (uniforms.spellGround
    ? max(pressAt(blade.base,interaction),pressAt(blade.base,uniforms.spellGround))
    : pressAt(blade.base,interaction)).clamp(0,1);
  const recovery = uniforms.growth.forms.element(blade.growth.toInt().add(16)).y;
  const press = pow(contact, recovery);
  const angle = press.mul(MEADOW_MAX_BODY_BEND);
  const safeAngle = angle.max(1e-4);
  const upright = angle.lessThan(1e-4);
  const horizontal = upright.select(float(0),height.mul(oneMinus(cos(angle.mul(ratio)))).div(safeAngle));
  const vertical = upright.select(height.mul(ratio),height.mul(sin(angle.mul(ratio))).div(safeAngle)).clamp(0,height);
  // phase is baked from canonical stem identity in double precision, unchanged by rebases.
  const direction = vec2(cos(blade.phase),sin(blade.phase));
  const arc = vec3(direction.x.mul(horizontal),vertical,direction.y.mul(horizontal));
  const centre = local.sub(ribbon);
  const folded = mix(centre,arc,smoothstep(0,.15,press)).toVar();
  folded.y.assign(folded.y.clamp(0,height));
  local.assign(folded.add(ribbon));
}

/**
 * The blade's render-space position (the batch mesh has an identity transform).
 *
 * @param {object} options
 * @param {object} options.uniforms createMeadowUniforms()
 * @param {object} options.tuning GrassTuning uniforms (wind, lengths)
 * @param {object} options.config stylizedSurface (dirt, path)
 * @param {number} options.bandCount bands that retire stems (3 when far cards take over)
 * @param {number} options.tileSize metres, for the footprint lookup
 * @param {object | null} [options.interaction] uniforms.interaction, when the field
 *   has an interaction map; without it the fold is not built at all
 */
export function createMeadowBladePosition({
  uniforms, tuning, config, bandCount, tileSize, interaction = null,
  normalOutput = null, sideOutput = null, gustOutput = null, heightOutput = null,
}) {
  return Fn(() => {
    const blade = meadowInstance(uniforms.origin, { clumped: uniforms.clumped });
    const bladeUv = uv();
    const r = bladeUv.y.clamp(0, 1).toVar();
    const local = vec3(0).toVar();
    if (normalOutput) normalOutput.assign(vec3(0, 1, 0));
    if (sideOutput) sideOutput.assign(float(0));
    if (gustOutput) gustOutput.assign(float(0));
    const distance = blade.base.xz.sub(cameraPosition.xz).length();
    const lod = lodCoverage({
      bands: uniforms.lodBands, retiringBands: uniforms.retiringBands, bandCount, distance, rank: blade.rank, appearance: uniforms.appearance, ratio: r,
    });
    if (heightOutput) heightOutput.assign(r);
    const hidden = distance.greaterThan(uniforms.maxDistance)
      .or(blade.strength.lessThanEqual(0))
      .or(lod.coverage.lessThanEqual(0));
    If(hidden, () => {
      local.assign(vec3(HIDDEN));
    });
    If(hidden.not(), () => {
      // Worn ground: tracks and the broad bare pockets cut the stand back.
      const pathWear = stylizedPathWearMask(blade.path, blade.canonical, {
        vergeWidth: float(config.path?.vergeWidth ?? 0.45),
        vergeCut: float(config.path?.vergeCut ?? 0.72),
        edgeScale: float(config.path?.edgeScale ?? 0.42),
        edgeWarp: float(config.path?.edgeWarp ?? 0.18),
      });
      const dirt = max(pathWear.wear, stylizedDirtMask(blade.canonical, {
        scale: float(config.dirt.scale),
        coverage: float(config.dirt.coverage),
        softness: float(config.dirt.softness),
        warp: float(config.dirt.warp),
      }));
      // Trodden by the player: blades press down under a print and rise as it fades.
      const trodden = meadowTrodden(blade, uniforms.origin, tileSize);
      const growth = blade.strength.mul(oneMinus(dirt.mul(config.dirt.bladeCut))).mul(oneMinus(trodden.mul(0.75)));
      // Thin dirt margins and sparse woodland pockets probabilistically instead of
      // compressing every stem into a tiny vertical spike out of soil.
      const growthKeep = growth.sub(0.14).div(0.44).clamp(0, 1);
      const sparseHide = growth.lessThan(0.58).and(blade.variation.greaterThanEqual(growthKeep));
      // Patchy stand height, as the donor's cinematic meadow: a slow noise sets
      // each patch's scale so the field has swells and hollows, not one level.
      const profile = meadowGrowthNodes(uniforms,blade);
      const tufts = uniforms.tufts;
      const occupancy = profile.tuft.occupancy.toVar();
      const plant = profile.plant;
      const seeds = meadowBladeSeeds(blade);
      const taperSeed = seeds.taper.toVar();
      const curveSeed = seeds.curve.toVar();
      const detail = meadowBladeDetail(distance);
      const slender = plant.shape.lessThan(0.5);
      const sedge = blade.shape.greaterThan(0.5).and(blade.shape.lessThan(1.5));
      const leaf = slender.select(oneMinus(profile.seedStem), sedge.select(1, 0.4));
      const stagger = oneMinus(detail.mul(leaf).mul(uniforms.appearance.heightSpread).mul(taperSeed));
      const height = profile.height.mul(mix(float(0.62), float(1), growth)).mul(plant.height).mul(stagger).toVar();
      // A short plant is a narrow one: width follows the stem's own height, so
      // short growth and worn ground read as slender blades, not broad wedges.
      const stature = height.div(profile.tallHeight.max(1e-3)).clamp(0, 1).toVar();
      const proportion = pow(stature, tufts.widthPower).max(tufts.widthFloor);
      const isSlenderBiome = blade.shape.lessThan(0.5);
      const isSeedAccent = isSlenderBiome.and(plant.shape.greaterThanEqual(0.5)).and(plant.shape.lessThan(1.5)).toVar();
      const isFineLeafAccent = isSlenderBiome.and(plant.shape.greaterThanEqual(2.5)).and(plant.shape.lessThan(3.5)).toVar();
      const isBroadleafCluster = blade.shape.greaterThan(1.5)
        .or(plant.shape.greaterThan(1.5).and(plant.shape.lessThan(2.5))).toVar();
      const fullWidth = profile.width
        .mul(proportion)
        .mul(tuning.widthScale)
        .mul(sqrt(blade.strength))
        .mul(uniforms.widthScale)
        .mul(mix(float(1), uniforms.taper, r))
        .mul(mix(0.88, 1.12, blade.variation))
        .mul(plant.width)
        .mul(profile.speciesWidth)
        .mul(lod.width);
      const bloom = meadowBloom(blade.rank, uniforms.growth.forms.element(blade.growth.toInt().add(16)).w, uniforms.season.x);
      const flare = bloom.mul(smoothstep(0.6, 0.8, r)).mul(detail).mul(0.38);
      const width = fullWidth.mul(silhouette(plant.shape, blade.shape, r, taperSeed, profile.seedStem).add(flare));
      const t = MEADOW_BLADE_SHAPE_TUNING;
      const lateralSweep = isBroadleafCluster.select(
        r.mul(r).mul(height).mul(curveSeed.sub(0.5).mul(t.broadleafAsymmetry)),
        isFineLeafAccent.select(r.mul(r).mul(height).mul(curveSeed.sub(0.5).mul(0.14)), float(0)),
      );
      const baseCurve = (finish.blades ? uniforms.curve.mul(grass.curve) : uniforms.curve).mul(profile.curve)
        .mul(profile.speciesCurve).mul(mix(0.65, 1.45, curveSeed));
      const accentNod = isSeedAccent.select(
        pow(r, 2.4).mul(height).mul(mix(0.08, 0.22, curveSeed)),
        isFineLeafAccent.select(pow(r, 1.9).mul(height).mul(mix(0.10, 0.24, curveSeed)), float(0)),
      );
      const broadleafReach = isBroadleafCluster.select(
        pow(r, 2.05).mul(height).mul(mix(float(t.broadleafReachMin), float(t.broadleafReachMax), curveSeed)),
        float(0),
      );
      const reach = accentNod.add(broadleafReach);
      const tipDroop = isBroadleafCluster.select(
        pow(r, 2.65).mul(height).mul(mix(float(t.broadleafDroopMin), float(t.broadleafDroopMax), curveSeed)),
        isSeedAccent.select(
          pow(r, 2.8).mul(height).mul(mix(0.04, 0.11, curveSeed)),
          isFineLeafAccent.select(pow(r, 2.4).mul(height).mul(mix(0.05, 0.13, curveSeed)), float(0)),
        ),
      );
      const turn = taperSeed.mul(2).sub(1).mul(uniforms.appearance.bladeTwist).mul(detail).mul(leaf);
      const rotation = meadowRibbonRotation(blade.rotation, r, turn).toVar();
      const section = meadowSectionOffset({
        position: positionLocal, rotation, width, fullWidth, ratio: r, form: profile.form, fold: profile.fold,
        ...meadowSectionFade(uniforms.lodBands, distance),
      });
      if (sideOutput) sideOutput.assign(section.side);
      const ribbon = section.ribbon.toVar();
      const facing = vec2(blade.rotation.x.negate(), blade.rotation.y);
      const sweep = blade.rotation.yx.mul(lateralSweep).add(facing.mul(reach));
      const bendPower = pow(r, uniforms.stiffness);
      // A tuft's stems share a lean and splay together; stragglers and broadleaf clusters arch asymmetrically.
      const shoulder = profile.tuft.shoulder.mul(plant.shape.lessThan(0.5).or(isBroadleafCluster).select(1, 0));
      const flowWeight = tufts.lean.add(tufts.moundFlow.mul(shoulder).mul(oneMinus(tufts.lean))).clamp(0, 1);
      const phaseOffset = isBroadleafCluster.select(curveSeed.mul(2.4), float(0));
      const stemSide = slender.or(sedge).select(facing, vec2(cos(blade.phase.add(phaseOffset)), sin(blade.phase.add(phaseOffset))));
      const fan = meadowFan(blade, profile.form, facing, stemSide);
      const restMix = mix(fan.side, profile.tuft.lean, isBroadleafCluster.select(flowWeight.mul(0.45), flowWeight).mul(fan.flow)).toVar();
      const restDirection = restMix.div(restMix.length().max(1e-3));
      // Keep a gentle resting splay even on shaded woodland stems so short blades
      // arch naturally instead of standing vertically like little pointed spikes.
      const strengthArch = blade.strength.mul(0.35).add(0.65);
      const splay = mix(float(0.56), float(1.36), curveSeed).mul(sedge.select(t.sedgeSplay, 1));
      const shapeBendScale = isBroadleafCluster.select(
        mix(float(1.18), float(1.62), curveSeed),
        isSeedAccent.or(isFineLeafAccent).select(mix(float(0.88), float(1.42), taperSeed), splay),
      );
      const restAngle = uniforms.baseBend.mul(strengthArch).mul(HALF_PI)
        .mul(mix(tufts.bendIsolated, tufts.bendCore, occupancy)).mul(profile.rest)
        .mul(float(1).add(tufts.moundSplay.mul(shoulder))).mul(profile.speciesRest)
        .mul(shapeBendScale).mul(fan.bend).clamp(0, HALF_PI);
      // The weather's advected field determines the local direction and strength.
      // Coherent fronts travel downwind; an independent high-frequency tip flutter
      // avoids forcing every blade in a tuft to move in lockstep.
      const wind = sampleWorldWindCanonical(blade.canonical);
      const direction = wind.direction;
      const gust = wind.envelope.clamp(0.35, 3.5);
      const across = vec2(direction.y.negate(), direction.x);
      const { wave, phase, front, pressure } = meadowWindFrontNodes(blade, uniforms, tuning, wind);
      const secondary = sin(phase.mul(2.25)
        .add(wave.across.mul(tuning.windFrequency.mul(0.42))).add(1.3))
        .mul(uniforms.wind.secondaryStrength);
      const turbulence = sin(wave.across.mul(tuning.windFrequency.mul(1.9))
        .sub(uniforms.time.mul(tuning.windSpeed.mul(0.7))).add(blade.phase.mul(0.6)).add(2.6))
        .mul(tuning.windTurbulence);
      // Pressure crests lean downwind; the negative half-cycle provides recovery.
      const waveLean = front.mul(0.28).add(secondary).add(turbulence).add(pressure.mul(0.72));
      const compliance = oneMinus(blade.variation.mul(tuning.windStiffnessRange))
        .mul(mix(tufts.windShort, float(1), stature)).mul(profile.wind);
      // The GPU ground-contact field, sampled once in the vertex stage: slope-matched root
      // normals, micro-sinking on angled terrain, and V06's shelter (which adds the eco texels).
      const groundContact = sampleGroundContactAt(blade.canonical, {
        canonical: true, includeBase: false, includeEco: vegetationResponseEnabled('V06'),
      });
      const exposure = windExposure(blade.canonical, direction, {
        canonical: true, family: 'meadowBlade', field: wind, context: groundContact,
      });
      const gustExposure = vegetationResponseEnabled('V06') ? null : exposure;
      if (gustOutput) {
        const sheen = pressure.clamp(0, 1).mul(wind.envelope.clamp(0, 2).mul(0.5));
        gustOutput.assign(gustExposure ? sheen.mul(gustExposure).min(1) : sheen);
      }
      const windAngle = tuning.windLean.add(waveLean.mul(tuning.windStrength))
        .mul(compliance).mul(gust).mul(blade.strength).mul(2)
        // V06: shelter and exposure at the blade root (h = 0); the clamp keeps its bounds.
        .mul(exposure ?? float(1))
        .clamp(-1.3, 1.3);
      const bend = restDirection.mul(restAngle).add(direction.mul(windAngle)).add(facing.mul(baseCurve));
      const arc = meadowBladeArc(bend, bendPower, height.mul(r));
      local.assign(arc.add(vec3(sweep.x, tipDroop.negate(), sweep.y)).add(ribbon));
      local.y.assign(local.y.max(0));

      const flutter = meadowTipFlutterNode({
        blade, wave, uniforms, tuning, wind,
        ratio: r, height, stature, distance, windResponse: gustExposure ? profile.wind.mul(gustExposure) : profile.wind,
      });
      local.x.addAssign(across.x.mul(flutter));
      local.z.addAssign(across.y.mul(flutter));

      // The player's body, last so it folds whatever the wind has already done.
      if (interaction) foldUnderBody(blade,local,ribbon,height,r,uniforms,interaction);

      // Sample the final deformed centreline before LOD shrink/world translation.
      if (normalOutput) {
        const baseline = meadowBladeWorldNormal(
          rotation, section.side, r, groundContact.normal,
        );
        normalOutput.assign(meadowCalmNormal(meadowBentNormalNode({
          baseline, centerline: local.sub(ribbon), ratio: r,
          height, distance, settings: uniforms.normals,
        }), groundContact.normal, distance));
      }

      const slopeSink = groundContact.inside.mul(float(0.015).add(groundContact.normal.y.oneMinus().mul(0.06)));
      local.assign(local.mul(clamp(lod.shrink, 0, 1)).add(blade.base).sub(vec3(0, slopeSink, 0)));
      If(sparseHide, () => {
        local.assign(vec3(HIDDEN));
      });
    });
    return local;
  })();
}
