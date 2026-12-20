import { authoredProps } from './authoredProps.generated.js';

/**
 * Town, farm and harbour props drawn from downloaded GLBs rather than built by
 * the workshop: haystacks, a woodpile, a farm cart and a wharf
 * (config/authored-props.yaml `settlement.kinds`). The plan places them like any
 * other prop, through SettlementOccupancy; the settlement view loads each
 * variant's scene on demand (SettlementAuthoredParts) and grades it as the
 * town's own `family` of material.
 *
 * Pure data, safe in terrain workers.
 */

const KINDS = authoredProps.settlement.kinds;

export const AUTHORED_KINDS = Object.freeze(Object.keys(KINDS));

export function isAuthoredKind(kind) {
  return Object.hasOwn(KINDS, kind);
}

/** One kind's catalog entries: a prop archetype with no recipe, its footprint and the scene drawn for it. */
export function authoredEntries(kind) {
  return Object.freeze(KINDS[kind].variants.map(({ scene, footprint, family }) => Object.freeze({
    archetype: 'authored', variant: 'authored', width: footprint[0], depth: footprint[1], height: 2,
    footprint: Object.freeze([...footprint]), scene, family,
  })));
}

/** The scene and material family of one pooled authored variant. */
export function authoredVariant(kind, variant) {
  const variants = KINDS[kind].variants;
  return variants[variant % variants.length];
}
