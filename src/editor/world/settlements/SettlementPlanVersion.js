import { OPENING_RULES_KEY } from '../../architecture/OpeningRules.generated.js';
import { TOWN_PLANTING_KEY } from './TownPlanting.generated.js';
import { REGION_BUILDINGS_KEY } from '../../../worldIdentity/RegionBuildings.generated.js';

/**
 * Changes whenever the same world would be given other towns, so nothing stored from them is reused:
 * plans, and the ground and plants laid out round them. The regions' building shares and the
 * rules for doors, windows and planting are part of it.
 */
export const SETTLEMENT_PLAN_VERSION = `39:${REGION_BUILDINGS_KEY}:${OPENING_RULES_KEY}:${TOWN_PLANTING_KEY}`;
