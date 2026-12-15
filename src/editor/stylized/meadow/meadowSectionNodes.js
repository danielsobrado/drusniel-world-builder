import { mix, oneMinus, smoothstep, vec2, vec3 } from 'three/tsl';
import { MEADOW_FORMS } from './meadowBotany.js';
import { SECTION } from './meadowSections.js';

/** A radial fan grows from each tuft. Nearby stems keep their own baked orientation. */
export function meadowFan(blade, form, facing, stemSide) {
  const rosette = form.equal(MEADOW_FORMS.rosette);
  const cushion = form.equal(MEADOW_FORMS.cushion);
  const radius = cushion.select(0.32, 0.5);
  const offset = blade.local.div(radius).fract().sub(0.5);
  const fan = offset.add(facing.mul(0.13));
  const radial = fan.div(fan.length().max(0.001));
  return {
    side: rosette.or(cushion).select(radial, stemSide),
    bend: rosette.select(1.25, cushion.select(1.45, 1)),
    flow: rosette.or(cushion).select(0.28, 1),
  };
}

/** The spine collapses onto the left edge and the leaflets onto their stalk before the mesh changes. */
export function meadowSectionOffset({ position, rotation, width, fullWidth, ratio, form, fold, near, split }) {
  const tag = position.z;
  const fork = tag.equal(SECTION.fork);
  const spine = tag.equal(SECTION.spine);
  const leaflet = tag.equal(SECTION.leaflet);
  const fern = form.equal(MEADOW_FORMS.fern).and(tag.equal(SECTION.shaft).or(tag.equal(SECTION.joint)).or(leaflet));
  const pinna = fullWidth.mul(2.15).mul(oneMinus(ratio.mul(0.55)));
  const stem = mix(width, leaflet.select(pinna, width.mul(0.17)), fern.select(near, 0));
  const side = spine.select(near.max(split).sub(1), position.x.mul(2));
  const offset = fork.select(position.x.mul(fullWidth).mul(split), side.mul(0.5).mul(stem));
  const ridge = spine.select(fold.mul(width).mul(near).mul(smoothstep(0, 0.2, ratio)), 0);
  const axis = vec2(rotation.y, rotation.x);
  const xz = axis.mul(offset).add(vec2(axis.y.negate(), axis.x).mul(ridge));
  return { ribbon: vec3(xz.x, 0, xz.y), side: fork.select(side.mul(split), side) };
}

export function meadowSectionFade(bands, distance) {
  const high = bands.element(0);
  const low = bands.element(2);
  return {
    near: oneMinus(smoothstep(high.x.sub(high.w), high.x, distance)),
    split: smoothstep(low.x, bands.element(3).x, distance),
  };
}
