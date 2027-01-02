import { color, dot, float, fract, mix, normalGeometry, normalViewGeometry, positionGeometry, select, smoothstep, vec3 } from 'three/tsl';
import { coatDetailFade, perturbByHeight } from '../../../render/materials/surfaceLayers/PbrCoatBlend.js';
import { gradedMossGrowth, mossGrowth } from '../surfaceCoatings/MossGrowthMask.js';
import { surfaceCoatings } from '../surfaceCoatings/SurfaceCoatingConfig.js';
import { surfaceCharacter } from './SurfaceCharacterConfig.js';

/** What a tree's character (`trunkCharacterNode`, 1 = average) does to its bark. */
const LICHEN = Object.freeze({ pale: '#aeae92', grey: '#87876f' });
/** Lichen thresholds on its patch field, from no potential to full (wide soft fade avoids horizontal cutoffs). */
const LICHEN_GROWTH = Object.freeze({ sparse: 0.82, dense: 0.42, edge: 0.24 });
/** Moss thresholds on its pad field. */
const PAD_GROWTH = Object.freeze({ sparse: 0.8, dense: 0.45 });
/** Half-width of a pad's fade, from the tree with the crispest cushions to the one only dusted with moss. */
const PAD_FADE = Object.freeze([0.07, 0.3]);
/** How dense its pads grow at most, as a share of `surfaceCharacter.barkMoss`, from the thinnest tree to the lushest. */
const PAD_BODY = Object.freeze([0.5, 1]);
/** What of the average tree's full moss its pads use, so a mossy tree still has room to grow more. */
const PAD_POTENTIAL = 0.65;
/** How far a pad buries the bark's own relief. */
const PAD_DEPTH = 0.7;
/** Metres a pad stands off the bark. */
const PAD_THICKNESS = 0.018;
/** Share of the damp side's moss that the dry side still grows. */
const DRY_SIDE = 0.35;
/** Metres up the trunk by which lichen takes over from the damp foot. */
const LICHEN_FROM = Object.freeze([0.3, 2.4]);
const STAIN = 0.2;
/** Share of a trunk its moss and lichen cover on the average tree, for the proxy's one flat colour. */
const MEAN_MOSS = 0.08;
const MEAN_LICHEN = 0.06;

/** How much higher than usual the moss climbs. */
export const mossReach = (moss) => moss.mul(0.45).add(0.55);

/** How much higher than usual the splashed soil reaches. */
export const dirtReach = (dirt) => dirt.mul(0.4).add(0.6);

/**
 * Moss as pads that thin out into tufts: a tree's own amount and the damp
 * (`shade` -1..1 toward the shaded side, `upward` faces, the foot) move the
 * threshold its patch field must clear. Each tree (`seed`) has its own fade and
 * density, drawn apart from its amount. Thin moss holds on in the bark's fissures.
 */
export function barkMossPads({ amount, seed, shade, upward, low, broad, micro, groove }) {
  const damp = shade.mul(0.5).add(0.5).mul(1 - DRY_SIDE).add(DRY_SIDE).max(upward);
  const field = smoothstep(0.2, 0.8, broad).mul(0.74).add(micro.g.mul(0.2)).add(groove.mul(0.12)).sub(0.03);
  return gradedMossGrowth({
    field,
    potential: amount.mul(PAD_POTENTIAL).mul(damp).mul(low),
    ...PAD_GROWTH,
    edge: mix(float(PAD_FADE[0]), float(PAD_FADE[1]), fract(seed.mul(7.7).add(0.5))),
    grain: micro.r.mul(0.65).add(groove.oneMinus().mul(0.35)),
    body: mix(float(PAD_BODY[0]), float(PAD_BODY[1]), fract(seed.mul(12.9).add(0.5))).mul(surfaceCharacter().barkMoss),
  });
}

/** A pad's own greens: dark in its hollows, yellow-green on its tufts, never one flat tone. */
export function barkMossColor({ palette, seed, micro, broad, luma }) {
  const sunny = micro.r.mul(0.6).add(broad.mul(0.5)).add(seed.mul(0.3)).clamp(0, 1);
  return mix(color(palette.dark), color(palette.light).mul(vec3(1.5, 1.4, 0.95)), sunny).mul(luma.mul(1.2).add(0.8));
}

/** The normal a pad lies on: the trunk's roundness, with little of the bark it covers, rounded off at its rim. */
export const padBase = (barkNormal, cover) => perturbByHeight(
  mix(barkNormal, normalViewGeometry, PAD_DEPTH).normalize(), cover.mul(PAD_THICKNESS).mul(coatDetailFade(surfaceCoatings().detail)), 0.8);

/**
 * Metres round the bole for the micro noise: across the face the trunk turns to us. The slant
 * `x + z` that carries the broad patches runs along two of a bole's four sides and smears detail there.
 */
export const boleAcross = () => select(normalGeometry.x.abs().greaterThan(normalGeometry.z.abs()), positionGeometry.z, positionGeometry.x);

/** Dry stains down the rain's runs: darker than average on a dirty trunk, cleaner on a clean one. */
export const runoffStain = (dirt, runs) => float(1).sub(dirt.sub(1).mul(runs).mul(STAIN)).clamp(0.6, 1.15);

/**
 * Crusty lichen on the drier, lighter side of the bole. It reads the patch and
 * micro noise the bark already samples; the moss coat is laid over it.
 */
export function barkLichen(bark, { amount, strength, shadedSide, broad, micro, height, snowLine }) {
  if (!(strength > 0)) return bark;
  const field = smoothstep(0.2, 0.8, broad).oneMinus().mul(0.5).add(micro.g.mul(0.5));
  const dry = shadedSide.oneMinus().mul(smoothstep(LICHEN_FROM[0], LICHEN_FROM[1], height).mul(0.7).add(0.3));
  const cover = mossGrowth({ field, potential: amount.mul(strength).mul(dry).mul(snowLine.oneMinus()), ...LICHEN_GROWTH });
  // A crust keeps some of the bark's own light and dark, so fissures still read through it.
  const luma = dot(bark, vec3(0.3, 0.59, 0.11));
  const crust = mix(color(LICHEN.grey), color(LICHEN.pale), micro.r).mul(luma.mul(1.6).add(0.55).min(1.1));
  return mix(bark, crust, cover.mul(0.45));
}

/** A proxy trunk's flat colour shifted as the near trunk's moss, lichen and dirt shift its mean. */
export function meanBarkCharacter(bark, gathered) {
  const extra = gathered.sub(1);
  const moss = color(surfaceCoatings().moss.palette.dark);
  const mossed = mix(bark, moss, extra.x.mul(MEAN_MOSS).clamp(0, 1));
  const crusted = mix(mossed, color(LICHEN.grey), extra.y.mul(MEAN_LICHEN).clamp(0, 1));
  return crusted.mul(float(1).sub(extra.z.mul(STAIN * 0.5)).clamp(0.7, 1.1));
}
