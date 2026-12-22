import { color, dot, float, mix, smoothstep, vec3 } from 'three/tsl';
import { mossGrowth } from '../surfaceCoatings/MossGrowthMask.js';
import { surfaceCoatings } from '../surfaceCoatings/SurfaceCoatingConfig.js';

/** What a tree's character (`trunkCharacterNode`, 1 = average) does to its bark. */
const LICHEN = Object.freeze({ pale: '#a7ae94', grey: '#7f897a' });
/** Lichen thresholds on its patch field, from no potential to full. */
const LICHEN_GROWTH = Object.freeze({ sparse: 0.86, dense: 0.42, edge: 0.07 });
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

/** Dry stains down the rain's runs: darker than average on a dirty trunk, cleaner on a clean one. */
export const runoffStain = (dirt, runs) => float(1).sub(dirt.sub(1).mul(runs).mul(STAIN)).clamp(0.6, 1.15);

/**
 * Crusty lichen on the drier, lighter side of the bole. It reads the patch and
 * micro noise the bark already samples; the moss coat is laid over it.
 */
export function barkLichen(bark, { amount, strength, shadedSide, patches, micro, height, snowLine }) {
  if (!(strength > 0)) return bark;
  const field = patches.oneMinus().mul(0.45).add(micro.g.mul(0.55));
  const dry = shadedSide.oneMinus().mul(smoothstep(LICHEN_FROM[0], LICHEN_FROM[1], height).mul(0.7).add(0.3));
  const cover = mossGrowth({ field, potential: amount.mul(strength).mul(dry).mul(snowLine.oneMinus()), ...LICHEN_GROWTH });
  // A crust keeps some of the bark's own light and dark, so fissures still read through it.
  const luma = dot(bark, vec3(0.3, 0.59, 0.11));
  const crust = mix(color(LICHEN.grey), color(LICHEN.pale), micro.r).mul(luma.mul(1.6).add(0.55).min(1.1));
  return mix(bark, crust, cover.mul(0.8));
}

/** A proxy trunk's flat colour shifted as the near trunk's moss, lichen and dirt shift its mean. */
export function meanBarkCharacter(bark, gathered) {
  const extra = gathered.sub(1);
  const moss = color(surfaceCoatings().moss.palette.dark);
  const mossed = mix(bark, moss, extra.x.mul(MEAN_MOSS).clamp(0, 1));
  const crusted = mix(mossed, color(LICHEN.grey), extra.y.mul(MEAN_LICHEN).clamp(0, 1));
  return crusted.mul(float(1).sub(extra.z.mul(STAIN * 0.5)).clamp(0.7, 1.1));
}
