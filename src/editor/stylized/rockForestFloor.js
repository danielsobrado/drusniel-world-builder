import { float, max } from 'three/tsl';

/**
 * How a boulder takes on the wood it stands in, from the World Surface Context
 * under it: the rock's own moss mask and top deposits, never a second coverage
 * system (docs/guides/rendering/surface-coatings-2026-12-08.md).
 */

/**
 * Multiplier on the rock's moss potential: under a closed canopy the shade and damp
 * let moss climb further (`gain` more); in the open the potential is unchanged.
 */
export function canopyMossGain(wsc, gain) {
  return float(1).add(wsc.canopy.mul(wsc.validity).mul(gain));
}

/**
 * Share of a bare top's deposit that takes the ground's colour: on open, unvegetated
 * ground the wind lifts its dust onto the stone (`dustFromGround`); under a canopy the
 * leaves fall on it, so a forest boulder's top carries the floor's litter (`litterOnTops`).
 */
export function topDepositGroundShare(wsc, { dustFromGround, litterOnTops }) {
  const blown = wsc.vegetationCoverage.oneMinus().mul(dustFromGround);
  const fallen = wsc.litter.mul(wsc.canopy).mul(litterOnTops);
  return wsc.validity.mul(max(blown, fallen));
}
