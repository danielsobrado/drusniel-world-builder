/** Combine the lighting terms before evaluating the shared virtual lights. */
export function blendParticleLighting({ ambient, sunColor, solidSun, volumeSun, occlusion, transmit, billow, effectLights }) {
  const solid = billow.oneMinus();
  const ambientWeight = solid.add(occlusion.mul(billow));
  const sunWeight = solidSun.mul(solid).add(volumeSun.mul(billow));
  return ambient.mul(ambientWeight)
    .add(sunColor.mul(sunWeight))
    .add(effectLights(transmit.mul(billow)));
}
