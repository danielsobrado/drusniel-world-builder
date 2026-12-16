import { REGION_BUILDINGS_KEY } from '../../../worldIdentity/RegionBuildings.generated.js';

/**
 * Changes whenever the same world would be given other towns, so nothing stored from them is reused:
 * plans, and the ground and plants laid out round them. The regions' building shares are part of it.
 */
export const SETTLEMENT_PLAN_VERSION = `28:${REGION_BUILDINGS_KEY}`;
