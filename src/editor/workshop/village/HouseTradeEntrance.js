import { Box3 } from 'three/webgpu';
import { facadeBeam } from './HouseFacade.js';
import { HouseKit } from './HouseKit.js';
import { storeyHostId, storeyRoot } from './HouseStoreys.js';

const EPSILON = 1e-5;
const TRADE_VARIANTS = new Set(['smithy', 'bakery', 'shop', 'tavern', 'deck-tavern', 'warehouse']);

export function tradeEntranceProfile(treatment, doorWidth, head, wallTop, span) {
  if (!['awning-front', 'covered-porch', 'flush-door'].includes(treatment)) return null;
  if (![doorWidth, head, wallTop, span].every(Number.isFinite) || doorWidth <= 0 || span <= 0) return null;
  const halfWidth = Math.min(doorWidth / 2 + 0.25, span / 2 - 0.12);
  const clearance = wallTop - head;
  if (!Number.isFinite(halfWidth) || halfWidth <= doorWidth / 2 || clearance < 0.18) return null;
  const reach = treatment === 'covered-porch' ? 0.65 : treatment === 'awning-front' ? 0.48 : 0.12;
  return { halfWidth, reach, high: head + Math.min(0.28, clearance - 0.06), low: head + 0.08 };
}

function boundsOf(sets) {
  const bounds = new Box3().makeEmpty();
  for (const geometry of Object.values(sets).flat()) {
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox);
  }
  return bounds;
}

/** Decorative trade additions must fit the existing house envelope, including its centre. */
export function buildTradeEntrance(kit, house, resolved, facades) {
  const treatment = kit.recipe.houseArchitecture?.entranceTreatment;
  if (!treatment || !TRADE_VARIANTS.has(kit.recipe.variant)) return false;
  const doorId = kit.recipe.openDoorId ?? 'door-1';
  const storey = house.storeys.find(item => (resolved.get(storeyHostId(item, 'front')) ?? [])
    .some(opening => opening.door && opening.componentId === doorId));
  if (!storey) return false;
  const facade = facades.get(storey.id)?.front;
  const door = resolved.get(storeyHostId(storey, 'front')).find(opening => opening.door && opening.componentId === doorId);
  if (!facade || !door) return false;
  const u = facade.length / 2 + door.centerX;
  const head = facade.y0 + door.bottom + door.springHeight + door.radius;
  const span = Math.min(u, facade.length - u) * 2;
  const profile = tradeEntranceProfile(treatment, door.width, head, facade.y1, span);
  if (!profile) return false;
  const base = boundsOf(kit.sets);
  if (base.isEmpty()) return false;
  const available = base.max.z - facade.origin[1] - 0.04;
  const reach = Math.min(profile.reach, available - 0.08);
  if (reach < 0.10) return false;
  const pending = Object.fromEntries(Object.keys(kit.sets).map(slot => [slot, []]));
  const detail = new HouseKit(kit.recipe, pending);
  const { halfWidth, high, low } = profile;
  const left = u - halfWidth, right = u + halfWidth;
  let accepted = false;
  try {
    detail.within(storeyRoot(storey), () => {
      // A lintel or shallow cantilever, with no posts in the entrance corridor.
      detail.add('wood', facadeBeam(facade, [left, high, 0.03], [right, high, 0.03], 0.10, { proud: 0.08 }));
      if (treatment !== 'flush-door') {
        const boards = Math.max(4, Math.ceil(halfWidth * 2 / 0.23));
        for (let i = 0; i < boards; i += 1) {
          const x = left + (i + 0.5) * halfWidth * 2 / boards;
          detail.add('wood', facadeBeam(facade, [x, high, 0.03], [x, low, reach], halfWidth * 2 / boards * 0.98, { proud: 0.035 }));
        }
        detail.add('wood', facadeBeam(facade, [left, low, reach], [right, low, reach], 0.085, { proud: 0.07 }));
        for (const x of [left, right]) {
          detail.add('wood', facadeBeam(facade, [x, head + 0.04, 0.03], [x, low, reach], 0.055, { proud: 0.055 }));
        }
      }
    });
    const extra = boundsOf(pending);
    if (extra.isEmpty() || extra.min.y < head - EPSILON || !base.containsBox(extra)) return false;
    for (const [slot, geometries] of Object.entries(pending)) kit.sets[slot].push(...geometries);
    accepted = true;
    return true;
  } finally {
    if (!accepted) for (const geometry of Object.values(pending).flat()) geometry.dispose();
  }
}
