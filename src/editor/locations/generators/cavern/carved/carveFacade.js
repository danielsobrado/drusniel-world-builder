import { planFace } from './facePlan.js';

/** Doors are cut deeper than windows. */
const DOOR_DEEPER = 1.3;
const UNLIT = Object.freeze({ material: 'carved', shade: 0.1, head: 0.1 }), DOOR = Object.freeze({ material: 'door', shade: 1, head: 0.6 }),
  LIT = Object.freeze({ material: 'window', shade: 1, head: 0.3 });

/** Metres into the rock the deepest opening of a style reaches. */
export const deepestCut = ({ depth }) => depth * DOOR_DEEPER;

/**
 * Cuts a planned face (planFace) into its rock: each bay with its opening, then what stands proud of it.
 *
 * @param {import('./CarvedSkin.js').CarvedSkin} skin
 * @returns {object} the plan, for whoever lights and furnishes the face
 */
export function carveFacade(skin, dimensions, style, random) {
  const face = planFace(dimensions, style, random), { height, edges, storey, storeys } = face;
  const shadeAt = (v) => 1.06 - 0.2 * v / height;
  for (const { from, to, opening, entrance, frames } of face.bays) {
    if (!opening) { skin.plain(from, to, shadeAt); continue; }
    const pane = entrance ? DOOR : opening.kind === 'door' || random() < style.lit ? LIT : UNLIT;
    skin.bay(from, to, { shape: style.opening, at: opening.u, width: opening.width, height: opening.height, foot: opening.v - from[1], frames,
      step: style.step, depth: entrance ? deepestCut(style) : style.depth }, shadeAt, pane);
  }
  for (let index = 1; index < edges.length; index += 1) skin.plain([edges[index - 1], storey * storeys], [edges[index], height], shadeAt);
  for (const { form, line, span, v, ...look } of face.parts) skin[form](line ?? span, ...(form === 'shelf' ? [v, look] : [look]));
  return face;
}
