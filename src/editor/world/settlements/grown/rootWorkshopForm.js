/**
 * A woodworker's and basket maker's shop among the roots: grown ribs arch over a floor of root-stone, woven
 * walls close three sides, and the front stands open to the street. The fire is kept to a clay hearth on
 * its own flags. Metres, in the workshop's frame: y up from the pad, front toward +z.
 */
export const ROOT_WORKSHOP = Object.freeze({
  footprint: Object.freeze([11.4, 8.4]),
  height: 5.4,
  half: Object.freeze({ width: 4.5, depth: 2.9 }),
  floor: 0.12,
  ribs: 5,
  ridge: Object.freeze({ y: 4.5, z: -0.4, droop: 0.75 }),
  eave: Object.freeze({ back: 2.15, front: 2.75, over: 0.75 }),
  wall: Object.freeze({ height: 2.1, thickness: 0.2 }),
  hearth: Object.freeze({ x: 3.15, z: -1.35, radius: 0.85, height: 1.5, flue: 6 }),
  /** Between the second post and the third: the hearth keeps the other end of the floor. */
  entrance: Object.freeze({ x: -1.125, z: 3.1, width: 1.9, height: 2.3 }),
});

const { half, floor, wall, hearth } = ROOT_WORKSHOP;

/** What stands on the floor: kind, place, turn and size [width, height, depth]. */
export const WORKSHOP_FURNITURE = Object.freeze([
  Object.freeze({ kind: 'bench', x: -1.3, z: -2.05, yaw: 0, size: [3.1, 0.86, 0.75] }),
  Object.freeze({ kind: 'horse', x: 1.1, z: 0.55, yaw: 0.5, size: [0.5, 0.6, 1.7] }),
  Object.freeze({ kind: 'baskets', x: -3.75, z: -0.6, yaw: 0, size: [0.9, 1, 1.7] }),
  Object.freeze({ kind: 'withies', x: -3.6, z: 1.5, yaw: 0.2, size: [0.7, 0.55, 1.5] }),
]);

/** Where each rib's feet stand, from −1 to 1 along the front. */
export const workshopRibs = () => Array.from({ length: ROOT_WORKSHOP.ribs }, (_, index) => index / (ROOT_WORKSHOP.ribs - 1) * 2 - 1);

export function rootWorkshopSolids() {
  const side = { y: 0, height: wall.height };
  return [
    { x: 0, z: 0, y: 0, width: half.width * 2, depth: half.depth * 2, height: floor, walkable: true },
    { ...side, x: 0, z: -half.depth, width: half.width * 2, depth: wall.thickness },
    ...[-1, 1].map((end) => ({ ...side, x: end * half.width, z: 0, width: wall.thickness, depth: half.depth * 2 })),
    ...workshopRibs().map((share) => ({ ...side, x: share * half.width, z: half.depth, width: 0.34, depth: 0.34 })),
    { y: 0, x: hearth.x, z: hearth.z, width: hearth.radius * 1.8, depth: hearth.radius * 1.8, height: hearth.height },
    ...WORKSHOP_FURNITURE.map(({ x, z, yaw, size: [width, height, depth] }) => ({ x, z, yaw, y: floor, width, depth, height })),
  ];
}
