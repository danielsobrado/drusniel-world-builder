import { P, outside, spot } from './cavernGeometry.js';

/** Width kept open for people on foot. */
const WALK = 1.8;
/** The street along each kind of district: metres out from its middle toward the void, and short of its ends. */
export const LANE = Object.freeze({ homes: 2, compound: 7.2, beds: 7.2 });
const LANE_END = 2.2;
/** The street round the market, metres from its middle. */
const RING_STREET = Object.freeze({ citadel: 7.4, pillar: 17.7, square: 5.5 });
const RING_STEPS = 32;

const way = (from, to, width = WALK) => ({ from, to, width });

/** From where a road lands on a place to the street that serves it. */
function inward(place, end) {
  const { at } = place;
  if (place.core) {
    const dx = end.x - at.x, dz = end.z - at.z, scale = RING_STREET[place.core] / Math.hypot(dx, dz);
    return P(at.x + dx * scale, at.y, at.z + dz * scale);
  }
  if (!place.role) return at;
  const lane = LANE[place.role], [a, b] = [spot(place, 0, lane), spot(place, 1, lane)];
  const along = (end.x - a.x) * (b.x - a.x) + (end.z - a.z) * (b.z - a.z);
  const limit = place.halfLength - LANE_END;
  return spot(place, Math.max(-limit, Math.min(limit, along)), lane);
}

/**
 * Every way that has to stay open for the whole city to be walked: the tunnel's mouth, the bridges, the
 * street round the market, the street along each district, and the step from each bridge to them.
 */
export function cavernWays({ ledge, market, districts, roads }) {
  const places = [ledge, market, ...districts];
  const radius = RING_STREET[market.core];
  const onRing = step => P(market.at.x + Math.cos(step / RING_STEPS * Math.PI * 2) * radius, market.at.y, market.at.z + Math.sin(step / RING_STEPS * Math.PI * 2) * radius);
  return [
    way(P(ledge.at.x, ledge.at.y, ledge.at.z + ledge.radius), ledge.at),
    ...Array.from({ length: RING_STEPS }, (_, step) => way(onRing(step), onRing(step + 1))),
    ...districts.map(place => way(...[-1, 1].map(end => spot(place, end * (place.halfLength - LANE_END), LANE[place.role])))),
    ...roads.flatMap(({ from, to, width }) => [
      way(from, to, width),
      ...[from, to].map(end => way(end, inward(places.find(place => outside(place, end.x, end.z) < 0), end))),
    ]),
  ];
}
