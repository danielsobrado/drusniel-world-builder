import { paneRoom } from './PaneRoom.js';
import { abs, color, dot, float, floor, fract, max, min, mix, normalGeometry, normalWorld, positionGeometry, positionWorld, cameraPosition, normalize, reflect, sin, smoothstep, step, uniform, vec2, vec3 } from 'three/tsl';

import { NOISE, planarNoise } from '../../editor/locations/materials/locationNoise.js';
import { foliageLight } from '../../editor/stylized/forest/foliageLight.js';

/** Firelight behind glass: warm, and held under white so the leading and the quarries still read. */
const WINDOW_GLOW = color('#ff9a3d');
/** At 1.15 every pane was one cream card, brighter than the room seen through the door beside it. */
const WINDOW_NIGHT = 0.6;
/**
 * Glass as the kit's towns draw it: faintly lit by day, so a window reads as a
 * room behind it. Old crown glass is never one sheet: each quarry is its own
 * piece, a little greener or paler or darker than the next, and it is glossy
 * enough to catch the sky.
 */
const PANE = vec3(0.1, 0.105, 0.09);
const PANE_GREEN = vec3(0.07, 0.1, 0.075);
const LEAD = vec3(0.03, 0.03, 0.03);
const PANE_DAY_GLOW = color('#ffe0a8').mul(0.014);
/** By day a quarry mirrors the sky or the dark street, by how it sits in its lead (more tilt than this and a window is a chequerboard): tilt, least mirror face on, and gain. */
const PANE_TILT = 0.13, PANE_MIRROR = 0.3, PANE_SKY = 1.15;
/**
 * Still water in a fountain or well: the workshop makes it of the same family, lying flat.
 * It mirrors the sky and never lights up at dusk.
 */
const WATER = vec3(0.035, 0.06, 0.062);
const WATER_ROUGHNESS = 0.08;
/** Diamond quarries of the leading, in metres along the diagonal. */
const QUARRY = 0.22;

/**
 * Leaded glazing over a recess face, from its position alone (the workshop
 * gives recesses no UVs): diamond quarries across the face's horizontal axis
 * and its height. 1 on the lead, 0 on the glass.
 */
function quarries() {
  const across = positionGeometry.x.mul(normalGeometry.z.negate()).add(positionGeometry.z.mul(normalGeometry.x));
  const u = across.add(positionGeometry.y).div(QUARRY);
  const v = across.sub(positionGeometry.y).div(QUARRY);
  const [a, b] = [fract(u), fract(v)];
  const edge = min(min(a, a.oneMinus()), min(b, b.oneMinus()));
  // Faces that look up or down (sills, soffits inside the reveal) stay plain.
  const lead = smoothstep(0.02, 0.045, edge).oneMinus().mul(smoothstep(0.4, 0.6, abs(normalGeometry.y)).oneMinus());
  // One value per quarry, from its integer cell: which piece of glass this is.
  const piece = fract(sin(floor(u).mul(12.9898).add(floor(v).mul(78.233))).mul(43758.5453));
  return { lead, piece };
}

/** The sky each quarry gives back, from its own tilt: one flat tan sheet read as board, not glass. */
function skyInPanes(piece) {
  const turn = fract(piece.mul(57.31));
  const normal = normalize(normalWorld.add(vec3(turn.sub(0.5), piece.sub(0.42), fract(piece.mul(91.7)).sub(0.5)).mul(PANE_TILT)));
  const sight = normalize(positionWorld.sub(cameraPosition));
  const grazing = float(1).sub(max(dot(sight.negate(), normal), 0));
  const mirror = mix(float(PANE_MIRROR), float(1), grazing.mul(grazing).mul(grazing));
  return foliageLight.skyColor.mul(smoothstep(-0.12, 0.5, reflect(sight, normal).y)).mul(mirror).mul(PANE_SKY);
}

/**
 * The lit room as a pane shows it: brighter where a flame stands, dim toward the corners. From noise
 * over the wall in metres, for a recess has no UVs to say where its own middle is.
 */
function roomBehind() {
  const across = positionGeometry.x.mul(normalGeometry.z.abs()).add(positionGeometry.z.mul(normalGeometry.x.abs()));
  const flame = planarNoise(NOISE.patch, vec2(across.mul(1.4), positionGeometry.y.mul(1.1)));
  return mix(float(0.22), float(1.7), smoothstep(-0.32, 0.34, flame));
}

/**
 * Glaze a workshop window recess: leaded glass, faintly lit by day as the kit
 * towns' are, glowing warm with `dusk` where `home` (0..1) says someone is in.
 * Shared by settlements (per-instance `home`) and the workshop and its baked
 * houses (always home), so a window looks the same everywhere.
 *
 * @param {object} recess the workshop's `recess` material
 * @param {{ dusk: import('three/tsl').Node, home: import('three/tsl').Node }} light
 */
export function glazeWindowRecess(recess, { dusk, home, mapped = false }) {
  const { lead, piece } = quarries();
  const pane = mix(PANE, PANE_GREEN, piece.mul(piece)).mul(piece.mul(0.5).add(0.75));
  const water = step(0.95, normalGeometry.y);
  recess.colorNode = mix(mix(pane, LEAD, lead), WATER, water);
  recess.roughnessNode = mix(mix(piece.mul(0.12).add(0.06), uniform(0.7), lead), WATER_ROUGHNESS, water);
  recess.metalnessNode = mix(uniform(0.12), uniform(0.3), lead);
  const glass = lead.oneMinus().mul(piece.mul(0.6).add(0.7));
  const lit = dusk.mul(home);
  const base = mix(PANE_DAY_GLOW.add(skyInPanes(piece)), WINDOW_GLOW.mul(WINDOW_NIGHT).mul(roomBehind()), lit);
  recess.emissiveNode = (mapped ? paneRoom(base, lit, dusk) : base).mul(glass).mul(water.oneMinus());
}
