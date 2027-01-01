import { REVISION } from 'three/webgpu';

/**
 * The three.js revision whose internals the adapters of this game were last checked against. They reach into the
 * renderer's attributes, textures, geometries, indirect draws and preparation frames; on another revision the ones
 * that can be done without turn themselves off. On an upgrade, compare those files of three before moving this.
 */
export const PINNED_REVISION = '188';
export const isPinnedThree = REVISION === PINNED_REVISION;
