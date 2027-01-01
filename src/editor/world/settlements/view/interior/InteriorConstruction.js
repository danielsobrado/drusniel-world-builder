import { roomHeight, HOUSE_SHELL } from '../SettlementInteriorGeometry.js';
import { hashInts } from '../../SettlementProfile.js';
import { planRoom } from './RoomPlan.js';
import { drawPiece } from './RoomFurnitureMesh.js';
import { drawFurnishing } from './RoomFurnishings.js';
import { interiorContext, interiorFinish, validateFinish } from './InteriorFinish.js';
import { drawInteriorFrame } from './InteriorFrame.js';
import { drawTrestle } from './TrestleFurniture.js';
import { joinedCounter } from './JoinedCounter.js';
import { JOIST_DROP } from './HearthLayout.js';
import { SIDE_PANE } from './WindowFrame.js';

function fits(shell, height, windows, frame, limits) {
  const { x0, x1, inner, back, doorLeft, doorRight } = shell;
  const span = inner - back;
  const bearing = height - JOIST_DROP - frame.plate;
  return Math.max(span, x1 - x0) <= limits.maxFrameSpan && span >= 2 * frame.pitch
    && Math.min(doorLeft - x0, x1 - doorRight) >= frame.door.jamb + limits.minWall
    && bearing > frame.dado + frame.rail + frame.brace.reach
    && (!windows || bearing >= SIDE_PANE.sill + SIDE_PANE.height + limits.minWindowWidth);
}

/** The pack's furnishings are shared with the standard room, so both must draw the same ones. */
function furnish(b, p, floor, height, props, recipe) {
  if (drawFurnishing(b, p, floor, props)) return;
  const { timber, seed } = recipe;
  const id = hashInts(seed, Math.round(p.x * 1000), Math.round((p.z ?? p.z0) * 1000));
  if (p.type === 'table' || (p.type === 'bench' && !p.back)) {
    drawTrestle(b, p, floor, timber, id);
  } else if (p.type === 'counter') {
    joinedCounter(b, p, floor, recipe, id);
  } else drawPiece(b, p, floor, height, props);
}

/** Optional factory for the normal settlement job. Its inputs never change the semantic plan. */
export function interiorConstruction(site, settings) {
  validateFinish(settings.finish);
  const context = interiorContext(site);
  return (building, shell) => fittedLayout(building, shell, interiorFinish(building, context, settings), settings.finish);
}

export function fittedLayout(building, shell, recipe, limits, tops = null) {
  const height = roomHeight(building);
  const plan = planRoom(building, shell, height, tops);
  if (!fits(shell, height, plan.windows, recipe.frame, limits)
    || building.door.height - HOUSE_SHELL.floorOffset <= 0) return null;
  return {
    ...plan,
    drawFrame: (b, floor, top, doorTop) => drawInteriorFrame(b, shell, plan, floor, top, doorTop, recipe),
    drawPiece: (b, p, floor, height, props) => furnish(b, p, floor, height, props, recipe),
  };
}
