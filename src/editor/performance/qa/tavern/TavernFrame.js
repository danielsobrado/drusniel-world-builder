import { drawInteriorFrame } from '../../../world/settlements/view/interior/InteriorFrame.js';
import { fitPartition } from './TavernSlider.js';

export function drawTavernFrame(b, room, floor, top, doorTop, study) {
  const recipe = { ...study, seed: room.settings.floorSeed };
  drawInteriorFrame(b, room.hall, { pieces: room.pieces, windows: true }, floor, top, doorTop, recipe,
    (soffit, member, right) => fitPartition(b, room, floor, top, soffit, member, right, study.frame));
}
