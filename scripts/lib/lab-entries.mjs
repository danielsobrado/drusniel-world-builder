/**
 * Every entry of a lab package that a worker reaches. Vite's scan does not look into workers, and an entry found late
 * reloads the page, so vite.config.js prepares these beforehand; test/lab-packages.test.js checks that each one exists.
 */
export const LAB_ENTRIES = Object.freeze([
  '@drusniel/population-simulator',
  '@drusniel/population-simulator/talk-worker',
  '@drusniel/procedural-house',
  '@drusniel/procedural-house/walls',
  '@drusniel/procedural-npc',
  '@drusniel/procedural-npc/three',
  '@drusniel/procedural-npc/worker',
  '@drusniel/procedural-stone',
  '@drusniel/procedural-stone/mining',
  '@drusniel/procedural-stone/mining/physics',
  '@drusniel/procedural-stone/mining/webgpu',
  '@drusniel/procedural-stone/pack',
  '@drusniel/procedural-stone/presets',
  '@drusniel/procedural-stone/webgpu',
  '@drusniel/procedural-stone/worker',
]);
