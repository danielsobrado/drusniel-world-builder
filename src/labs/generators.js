/**
 * Everything that makes `LabMesh`es, by lab. Each is a chunk of its own, loaded by the first job that needs it, in the
 * worker or, without one, on the calling thread.
 * @type {Readonly<Partial<Record<import('./contract.d.ts').LabId, () => Promise<import('./contract.d.ts').LabGenerator>>>>}
 */
export const GENERATORS = Object.freeze({
  workshop: () => import('../editor/world/settlements/view/settlementGenerator.js').then(({ settlementGenerator }) => settlementGenerator),
  houses: () => import('./houses.js').then(({ houses }) => houses),
  castles: () => import('./castles.js').then(({ castles }) => castles),
  stones: () => import('./stones.js').then(({ stones }) => stones),
});
