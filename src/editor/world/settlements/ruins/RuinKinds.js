import { RUIN_KINDS, RUIN_VARIANTS, SOLID_BLOCK, ruinEntrance, ruinForm } from './ruinForms.js';
import { wallSolids } from './ruinWall.js';

const DECK_STRIPS = 7;

/** A round floor as strips across it. */
const deckSolids = ({ y, radius }) => Array.from({ length: DECK_STRIPS }, (_, index) => {
  const strip = radius * 2 / DECK_STRIPS, z = -radius + strip * (index + 0.5);
  return { x: 0, z, y: y - 0.16, width: Math.sqrt(radius ** 2 - z * z) * 2, depth: strip + 0.02, height: 0.16, walkable: true };
});

/** What stands solid in one piece, in the mesh's frame. */
function ruinSolids(kind, variant) {
  const { walls, columns, blocks, decks } = ruinForm(kind, variant);
  return [
    ...walls.flatMap(wallSolids),
    ...walls.flatMap(({ host, thickness, openings }) => openings.filter(({ shut }) => shut).map(({ u, v, width, height }) => {
      const [x, , z] = host.at(u, 0, thickness / 2);
      return { x, z, y: v, yaw: host.yaw(u), width, depth: thickness, height };
    })),
    ...columns.map(({ x, z, radius, height }) => ({ x, z, y: 0, width: radius * 1.9, depth: radius * 1.9, height })),
    ...blocks.filter(({ size }) => size >= SOLID_BLOCK).map(({ x, z, yaw, size }) => ({ x, z, y: 0, yaw, width: size * 0.95, depth: size * 0.7, height: size * 0.5 })),
    ...decks.flatMap(deckSolids),
  ];
}

/** The pieces a people left above ground, as building kinds: their forms' entries, meshes and solids. */
export const RUINS = Object.freeze(Object.fromEntries(RUIN_KINDS.map((kind) => [kind, Object.freeze({
  variants: RUIN_VARIANTS,
  form: (variant) => { const form = ruinForm(kind, variant); return { footprint: form.footprint, height: form.height, entrance: ruinEntrance(form) }; },
  solids: (variant) => ruinSolids(kind, variant),
})])));
