import { FENCE, LOOKOUT, TENT } from '../lairs/campForms.js';
import { BEAST_DEN } from '../lairs/LairKinds.js';
import { emitTurned } from './SettlementSkylineGrown.js';

/** Linear colours of the massing, as the detailed pieces read from a distance. */
const ROCK = [0.1, 0.1, 0.085], HIDE = [0.13, 0.09, 0.06], WOOD = [0.1, 0.075, 0.05];
const { half, deck, roof } = LOOKOUT;

const tent = ({ half: wide, deep, ridge }) => [{ color: HIDE, stretch: [wide, deep], rings: [[1.1, -0.3], [0.62, ridge * 0.55], [0.12, ridge]] }];
/** Each kind as turned shapes (emitTurned), by variant where they differ. */
const MASSING = Object.freeze({
  [BEAST_DEN]: () => [{ color: ROCK, stretch: [1, 1.05], rings: [[5.2, -0.5], [5.1, 1.2], [3.8, 3], [1, 4.1]] }],
  banditTent: (variant) => tent(TENT[variant % TENT.length]),
  campFire: () => [{ color: ROCK, rings: [[0.8, -0.2], [0.6, 0.3]] }],
  stakeFence: () => [{ color: WOOD, stretch: [FENCE.length / 2, 0.16], rings: [[1.1, -0.4], [1.05, FENCE.height * 0.9]] }],
  lookoutStand: () => [{ color: WOOD, rings: [[half * 0.5, -0.4], [half * 0.5, deck], [half * 1.3, deck + 0.1], [half * 1.3, deck + 0.9]] }, { color: HIDE, rings: [[half * 1.5, roof - 0.2], [0.3, roof]] }],
});

/** Emit a lair's massing; false for any other kind. */
export const emitSkylineLair = (building, vertex, indices) => emitTurned(MASSING[building.kind]?.(building.variant), building, vertex, indices);
