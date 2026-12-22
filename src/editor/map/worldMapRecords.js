/** Reading burgs, markers and the player off a campaign, for whichever map draws them. */
import { canonicalWorldToNormalized } from './worldMapCoordinates.js';

/** How near the pointer must be to a symbol for its tooltip. */
export const HOVER_RADIUS_PX = 12;

export function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

/** Whether a burg or marker belongs on the map: it has a place, and Azgaar has not removed it. */
export function isOnMap(record) {
  return !record?.removed && Number.isFinite(Number(record?.x)) && Number.isFinite(Number(record?.y));
}

/** The record nearest by `distanceTo`, if one lies within `radius`. */
export function nearestRecord(records, radius, distanceTo) {
  let nearest = null;
  let nearestDistance = radius;
  for (const record of records ?? []) {
    if (!isOnMap(record)) continue;
    const distance = distanceTo(record);
    if (distance < nearestDistance) {
      nearest = record;
      nearestDistance = distance;
    }
  }
  return nearest;
}

/** Where the player stands as a share of the map, or null when there is no map or no player. */
export function playerOnMap(controller) {
  const campaign = controller.getCampaignData();
  const focus = controller.getPlayerFocusWorld();
  if (!campaign || !focus) return null;
  return canonicalWorldToNormalized(focus.x, focus.z, campaign.source.target, controller.tileSize);
}
