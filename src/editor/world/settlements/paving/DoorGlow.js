import { doorPlanPosition } from '../SettlementDecor.js';

/** The layer of firelight that open doors throw on the ground at night, one draw a town. */
export const DOOR_GLOW_LAYER = 'doorGlow';

/** Metres the light reaches from the threshold, and its half-width there and at its end. */
const REACH = 3.6;
const HALF_WIDTH = Object.freeze([0.6, 2]);
const ROWS = 5;
const ACROSS = Object.freeze([-1, -0.5, 0, 0.5, 1]);

/**
 * The fan of light before one building's door. `edge` is how much of it is gone:
 * 0 on the threshold, 1 along the rim, where the fan ends without a line.
 *
 * @param {{ vertex: Function, quad: Function }} buffer a SurfaceBuffer of the glow layer
 */
export function addDoorGlow(buffer, building, heightAt) {
  if (!building.door) return;
  const [doorX, doorZ] = doorPlanPosition(building);
  const sin = Math.sin(building.yaw), cos = Math.cos(building.yaw);
  let previous = null;
  for (let row = 0; row <= ROWS; row += 1) {
    const share = row / ROWS, out = share * REACH;
    const half = HALF_WIDTH[0] + (HALF_WIDTH[1] - HALF_WIDTH[0]) * share;
    const line = ACROSS.map((side) => {
      const left = (1 - side * side) * (1 - share) ** 1.4;
      return buffer.vertex(doorX + sin * out + cos * side * half, doorZ + cos * out - sin * side * half, 1 - left, heightAt, 1);
    });
    if (previous) {
      for (let i = 0; i < ACROSS.length - 1; i += 1) buffer.quad(previous[i], previous[i + 1], line[i + 1], line[i]);
    }
    previous = line;
  }
}
