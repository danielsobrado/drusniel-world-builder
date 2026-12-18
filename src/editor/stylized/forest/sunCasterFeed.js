/**
 * V02 caster feed: who can say, for a region, every solid that could shade it. One source at a
 * time (the collision world in play); none registered means nothing is known and every texel
 * keeps the raw solid shadow. A source answers `casters(aabb)` with `{ ready, boxes }`:
 * `ready` only when every owner chunk under the region is built and every solid family is
 * represented; `revision()` changes whenever any collider is added, removed or replaced.
 */
let source = null;

export function registerSunCasterSource(next) {
  source = next;
  return () => { if (source === next) source = null; };
}

export function sunCasterSource() {
  return source;
}

/**
 * Solid families a feed must carry before it can vouch for a region. A town is either kit
 * `towns` or `settlements`. Objects and constructions are required where their collision is
 * configured off, because their meshes still draw and cast.
 */
export const REQUIRED_SOLID_FAMILIES = Object.freeze(['trees', 'rocks', ['settlements', 'towns'], 'objects', 'constructions']);

export function solidFamiliesComplete(present) {
  const ids = new Set(present);
  return REQUIRED_SOLID_FAMILIES.every(family => (Array.isArray(family) ? family.some(id => ids.has(id)) : ids.has(family)));
}

/**
 * The collision world as a caster feed. Blocking and walkable colliders are solids (trunks,
 * rocks, objects, constructions, buildings and decks); triggers are not. Crowns have no
 * collider, so foliage never counts as a blocker.
 *
 * @param {{ world: object, components: string[] }} runtime from `createCollisionRuntime`
 * @param {number} solidLayers COLLISION_LAYERS.solid
 */
export function collisionSunCasterSource(runtime, solidLayers) {
  const familiesComplete = solidFamiliesComplete(runtime.components ?? []);
  const scratch = [];
  return Object.freeze({
    id: 'collision',
    familiesComplete,
    revision: () => runtime.world.revision,
    casters(aabb) {
      if (!familiesComplete || !runtime.world.checkAabbReadiness(aabb).ready) return { ready: false, boxes: [] };
      const boxes = runtime.world.collectCandidates(aabb, solidLayers, scratch).map(collider => collider.aabb);
      return { ready: true, boxes };
    },
  });
}
