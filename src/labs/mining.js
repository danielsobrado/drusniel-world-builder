import { createBallisticAnimator } from '@drusniel/procedural-stone/mining';
import { RockBuilder } from '@drusniel/procedural-stone/mining/webgpu';

/** Mining of the Stone Lab: how rock breaks, what it is worth, and how it looks, sounds and feels. Loaded on demand. */
export {
  DEFAULT_PHASES, growOutcrops, MATERIAL_CONFIG, meshInPlace, meshVolume, NO_DAMAGE, normalizeMaterial, oreVolume, solidFromMesh, strikeRock,
  veinOrigin, withoutPiece, workToBreak, yieldOf,
} from '@drusniel/procedural-stone/mining';
export {
  createMinedGeometry, createMinedNodeMaterial, createParticleNodeLooks, createToolModel, MinedState, MineParticles, MineSound,
  MINING_CONFIG, miningLook, rimCracks, sharedCrystals, ToolSwing,
} from '@drusniel/procedural-stone/mining/webgpu';

/** Breaks rocks on a thread of its own. */
export const startRockBuilder = () => new RockBuilder(() => new Worker(new URL('./mining.worker.js', import.meta.url), { type: 'module', name: 'rock-breaking' }));

/** What moves broken rock: Rapier, or plain flight where it does not load. */
export async function startRubble() {
  try {
    const { createRapierAnimator } = await import('@drusniel/procedural-stone/mining/physics');
    return await createRapierAnimator();
  } catch (error) {
    console.warn('The physics of broken rock did not load; pieces fly without it.', error);
    return createBallisticAnimator();
  }
}
