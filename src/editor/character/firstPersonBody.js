import { bool, positionView, uniform } from 'three/tsl';

/**
 * Cuts the player's own body away around the eye in first person.
 *
 * The walking camera's near plane (0.5 m) used to do this by accident. Near water that plane closes to 6 cm, so that
 * waves are not cut, and a swimmer then saw the inside of their own body.
 */
export const FIRST_PERSON_BODY_CLEARANCE_M = 0.5;

const clearance = uniform(0);

/** Give a body's material the cut, before it is compiled. Its shadow stays whole. */
export function cutBodyAtEye(material) {
  const clear = positionView.z.negate().greaterThanEqual(clearance);
  // A plain glTF material carries these over when the renderer turns it into a node material.
  material.maskNode = material.maskNode ? material.maskNode.and(clear) : clear;
  material.maskShadowNode ??= bool(true);
  return material;
}

/** @param {boolean} firstPerson seen from outside, the body is drawn whole */
export function setBodySeenFromInside(firstPerson) {
  clearance.value = firstPerson ? FIRST_PERSON_BODY_CLEARANCE_M : 0;
}
