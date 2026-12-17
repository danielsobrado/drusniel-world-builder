import { FaceLedger } from '../../../architecture/FaceLedger.js';

/** Shape of an opening in a grown wall: width, sill, head, all in metres; the head is a pointed bough arch. */
export const GROWN_OPENINGS = Object.freeze({
  door: Object.freeze({ width: 1.14, sill: 0, head: 2.2 }),
  window: Object.freeze({ width: 0.86, sill: 0.95, head: 2 }),
});
/** How much of a frame's limbs has to stand free of the ribs; the rest may grow into them. */
const FRAME = 0.06;

/**
 * What fills each bay of a round wall, `[index]: 'door' | 'window' | null`: the openings asked for, as far as the
 * rules for doors and windows (FaceLedger) leave room for them between the ribs.
 * @param {{ bays: number, radius: number, wall: number, rib: number }} room `rib`: a rib's girth from its middle, metres
 * @param {Record<number, 'door'|'window'>} asked by bay
 */
export function grownBayOpenings({ bays, radius, wall, rib }, asked) {
  const width = Math.PI * 2 * radius, bay = width / bays, middle = (index) => -width / 2 + bay * (index + 0.5);
  const ledger = new FaceLedger({ width, height: wall, closed: true });
  for (let index = 0; index < bays; index += 1) ledger.build({ line: [[middle(index) - bay / 2, 0], [middle(index) - bay / 2, wall]], half: rib });
  const fits = Object.entries(asked).sort(([, kind]) => (kind === 'door' ? -1 : 1)).filter(([index, kind]) => {
    const { width: across, sill, head } = GROWN_OPENINGS[kind], opening = { kind, u: middle(Number(index)), v: sill, width: across, height: head - sill, rim: FRAME };
    if (ledger.refusal(opening)) return false;
    ledger.openings.push(opening);
    return true;
  });
  const made = Object.fromEntries(fits);
  return Object.freeze(Array.from({ length: bays }, (_, index) => made[index] ?? null));
}
