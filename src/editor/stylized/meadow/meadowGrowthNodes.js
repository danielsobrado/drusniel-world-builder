import { mix, smoothstep } from 'three/tsl';
import { stormSnowCoverAtCanonical } from '../../weather/storm/snowField/snowFieldState.js';
import { meadowGroundStyle } from './meadowGroundStyle.js';
import { meadowMicrohabitatNodes, meadowMicrohabitatShare } from './meadowMicrohabitat.js';
import { meadowNoise } from './meadowNoise.js';
import { meadowStandNodes } from './meadowStandNodes.js';
import { meadowPlantNodes } from './meadowPlantNodes.js';
import { meadowPlantMotionNodes } from './meadowPlantMotionNodes.js';
import { MEADOW_CARD_HEIGHT_CONTRAST, MEADOW_CARD_STATURE, MEADOW_GAP_RAMP, MEADOW_SHORT_FLOOR, MEADOW_SHORT_STAND, MEADOW_TALL_RAMP, MEADOW_TALL_TUFT_RELIEF } from './meadowTuftField.js';
import { meadowTuftNodes } from './meadowTuftNodes.js';
/** 1 in a short stand, 0 in a sward tall enough to shade its own roots. */
export function meadowShortStand(tallHeight) {
  return smoothstep(MEADOW_SHORT_STAND[0],MEADOW_SHORT_STAND[1],tallHeight).oneMinus();
}
/** Combine patch, tuft, species and microhabitat responses within the stand envelope. */
export function meadowGrowthNodes(uniforms,instance,cards=false) {
  const form=uniforms.growth.forms.element(instance.growth.toInt());
  const responseRow=uniforms.growth.forms.element(instance.growth.toInt().add(16));
  const dimensions=uniforms.growth.dimensions.element(instance.growth.toInt());
  const noise=meadowNoise(instance.canonical.div(dimensions.w)).clamp(0,1);
  const tuft=meadowTuftNodes(instance.canonical);
  const ramp=smoothstep(MEADOW_TALL_RAMP[0],MEADOW_TALL_RAMP[1],noise).toVar();
  const weight=uniforms.tufts.height.mul(ramp.mul(-MEADOW_TALL_TUFT_RELIEF).add(1));
  const stemShare=mix(ramp,tuft.occupancy,weight).clamp(0,1);
  const area=uniforms.groundStyle
    ? meadowGroundStyle(instance.canonical,uniforms.groundStyle.mul(form.x))
    : null;
  const micro=meadowMicrohabitatNodes(
    area,uniforms.growth.accents.element(instance.growth.toInt().add(48)),
  );
  micro.wind=micro.wind.mul(responseRow.x);
  const plant=meadowPlantNodes(uniforms,instance,micro);
  // Accent reeds and broad leaves retain their shape even inside grass tufts.
  const moundStrength=plant.shape.lessThan(.5).select(uniforms.tufts.moundHeight,0);
  const crowned=stemShare.add(stemShare.oneMinus().mul(tuft.crown).mul(moundStrength)).clamp(0,1);
  const microShare=meadowMicrohabitatShare(crowned,micro);
  const share=cards?microShare.sub(.5).mul(MEADOW_CARD_HEIGHT_CONTRAST).add(.5):microShare;
  const response=uniforms.growth.density.element(instance.growth.toInt());
  const motion=plant.shape.equal(instance.shape).and(instance.shape.equal(form.w))
    .select(response.yzw,meadowPlantMotionNodes(plant.shape));
  const species=cards?null:meadowStandNodes(
    instance.canonical,instance.rank,uniforms.growth.accents.element(instance.growth.toInt().add(32)),
  );
  const stand=cards?MEADOW_CARD_STATURE:species.height;
  const areaHeight=area?.height??1;
  // A short stand gathers into plants: stragglers between tufts drop out rather
  // than standing as an even speckle of spikes over bare ground.
  // Cards keep the same cut, so a short stand stays patchy past the blades.
  const gap=mix(1,smoothstep(MEADOW_GAP_RAMP[0],MEADOW_GAP_RAMP[1],tuft.occupancy),uniforms.tufts.gapCut.mul(meadowShortStand(dimensions.y)));
  // Storm snow (SnowCover) weighs a stand down, as biome frost does (applyBiomeLooks SNOW_FLATTEN).
  const stormSettle=stormSnowCoverAtCanonical(instance.canonical).mul(-.4).add(1);
  const dormancy=uniforms.season.z.mul(.38).add(uniforms.season.y.mul(.10)).mul(responseRow.z);
  return {share,stand,primaryShape:form.w,form:form.y,fold:form.z,height:mix(dimensions.x.mul(MEADOW_SHORT_FLOOR),dimensions.y,share).mul(stand).mul(areaHeight).mul(gap).mul(stormSettle).mul(dormancy.oneMinus()),
    tallHeight:dimensions.y,tuft,micro,plant,seedStem:species?.seedStem,
    width:dimensions.z.mul(micro.width),density:response.x,
    wind:motion.x.mul(micro.wind),rest:motion.y,curve:motion.z,
    speciesWidth:cards?1:species.width,speciesRest:cards?1:species.rest,speciesCurve:cards?1:species.curve};
}
