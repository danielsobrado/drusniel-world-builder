import { craft } from './settings.generated.js';
import { clamp, fine, noise, TAU } from './finish.js';

export const detailedEnvelope = recipe => craft.groups.envelope && recipe && fine(recipe);

/** Coherent drainage lanes continue down neighbouring courses. */
export function runoff(seed, widthCoordinate, slopeCoordinate, age) {
  const x = widthCoordinate*1.35;
  const lane = Math.floor(x), t = x-lane;
  const influence = noise(seed,'rain',lane)*(1-t) + noise(seed,'rain',lane+1)*t;
  return clamp(age)*clamp(slopeCoordinate)**2*influence*craft.wear.moisture;
}

export function shadeVertices(geometry, weight) {
  const { position, color } = geometry.attributes;
  if (!color) return geometry;
  for (let i=0; i<position.count; i++) {
    const w = clamp(weight(position.getX(i),position.getY(i),position.getZ(i)));
    color.setXYZ(i,color.getX(i)*(1-w),color.getY(i)*(1-w*0.86),color.getZ(i)*(1-w));
  }
  color.needsUpdate = true;
  return geometry;
}

/** Bend reflected highlights only. The glass stays inside its authored reveal. */
export function glassRipples(geometry,seed) {
  const { position,normal } = geometry.attributes;
  const phase = TAU*noise(seed,'glass');
  for (let i=0; i<normal.count; ++i) {
    const z = normal.getZ(i);
    if (Math.abs(z)<0.98) continue;
    const x = normal.getX(i)+0.029*Math.sin(phase+position.getX(i)*8+position.getY(i)*5);
    const y = normal.getY(i)+0.016*Math.cos(phase+position.getY(i)*9);
    const length = Math.hypot(x,y,z);
    normal.setXYZ(i,x/length,y/length,z/length);
  }
  return geometry;
}
