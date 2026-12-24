import { alcoveOver } from './CavernRock.js';
import { LEDGE, PARASOLS, dressed } from './placeDressing.js';

const P = (x, y, z) => ({ x, y, z });
const TURN = Math.PI * 2;

/**
 * The showcase city, laid out by hand: a market island with houses to the west, a compound
 * to the east and fungus beds at the back. Towns get a plan of their own (planCavern), in this shape.
 */
export function authoredCavern() {
  const market = P(0, 8, -72);
  const districts = [
    { role: 'homes', at: P(-41, 14, -72), yaw: 0, halfLength: 27, storeys: [5.5, 10] },
    { role: 'compound', at: P(41, 2, -78), yaw: 0, halfLength: 23 },
    { role: 'beds', at: P(0, -6, -113), yaw: 0, halfLength: 25, rows: 3 },
  ].map(dressed);
  return {
    form: 'authored',
    gate: P(0, 16, 7),
    ledge: { at: P(0, 16, -23), radius: 9.5, crystals: LEDGE.crystals(), growth: LEDGE.growth() },
    voids: [
      { at: P(0, 20, -72), rx: 57, ry: 41, rz: 55, smooth: 0 },
      { at: P(28, 24, -52), rx: 31, ry: 31, rz: 31, smooth: 5 },
      { at: P(-30, 16, -96), rx: 33, ry: 29, rz: 31, smooth: 5 },
    ],
    alcoves: districts.map(alcoveOver),
    headroom: [{ from: P(0, 16, 7), to: P(0, 16, -14), halfWidth: 3.6, height: 6 }],
    market: {
      at: market, radius: 21.5, core: 'citadel', crown: true, 
      crystals: Array.from({ length: 6 }, (_, index) => ({ angle: index / 6 * TURN, radius: 8.6 })),
      growth: Array.from({ length: 10 }, (_, index) => index / 10 * TURN + 0.2).map(angle => ({ x: Math.cos(angle) * 18.2, z: Math.sin(angle) * 18.2 })),
      ring: Array.from({ length: 9 }, (_, index) => ({ angle: index / 9 * Math.PI * 2 + 0.35, stall: index % 3 === 2, radius: 14 })),
    },
    spindle: P(0, 29, -72),
    districts,
    parasols: PARASOLS,
    perches: [
      { at: P(-46, 29, -58), half: 12 }, { at: P(46, 23, -50), half: 11 },
      { at: P(30, 31, -104), half: 10 }, { at: P(-38, 33, -100), half: 9 },
    ],
    pillars: [
      { foot: P(27, -18, -101), head: P(22, 62, -96), footRadius: 6.5, headRadius: 4.5 },
      { foot: P(-25, -18, -43), head: P(-20, 62, -40), footRadius: 5.5, headRadius: 3.5 },
      { foot: P(0, 64, -72), head: P(0, 29, -72), footRadius: 13, headRadius: 2.2 },
    ],
    roads: [
      { from: P(0, 16, -30), to: P(0, 8, -52.6), width: 5.2, spans: 3, parapet: 1.1 },
      { from: P(-19.4, 8, -72), to: P(-33.4, 14, -72), width: 3.6, spans: 2, parapet: 1 },
      { from: P(19.4, 8, -76), to: P(33.4, 2, -78), width: 3.6, spans: 2, parapet: 1 },
      { from: P(9, 8, -90.2), to: P(21.5, -6, -105.6), width: 3.2, spans: 2, parapet: 1 },
    ],
    deep: true,
    lampPosts: [P(-6, 8, -62), P(7, 8, -80), P(-9, 8, -79), P(10, 8, -66), P(-36, 14, -58), P(-36, 14, -84), P(37, 2, -70)],
    growth: [P(-17.5, 8, -72), P(-35.4, 14, -70), P(17.5, 8, -76), P(35.4, 2, -80), P(8, 8, -88), P(20, -6, -103)],
    shrine: { at: P(-6.8, 16, -24.5), yaw: 0.6 },
    obelisk: P(0, 8, -59.5),
    censers: [{ at: P(-8.2, 8, -68.5), yaw: 0.4 }, { at: P(8.2, 8, -74.5), yaw: -2.6 }],
    hanging: 1,
    boats: [{ at: P(17.5, -13.48, -96), yaw: 0.8 }],
  };
}
