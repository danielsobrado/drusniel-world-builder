/**
 * Bridges over dry ravines: the spans `TrailGrading` marks where a road's deck
 * leaves the ground (see world/TrailBridges.js), turned into the same bridge
 * records the water crossings use, so `pathBridgeGeometry` draws them as stone
 * abutments, timber stringers, plank deck and trestle bents down to the ground.
 */

/** Trestle bents stand about this far apart along a dry span. */
export const DRY_BENT_SPACING_METERS = 9;

/**
 * One straight bridge record from its two bank points (world metres, Y up)
 * and their deck heights. `groundAt(x, z)` is the ground the bents stand on.
 */
export function dryBridgeRecord({ startX, startZ, endX, endZ, deckA, deckB, halfWidth, groundAt }) {
  const dx = endX - startX;
  const dz = endZ - startZ;
  const length = Math.hypot(dx, dz);
  if (!(length > 1)) return null;
  const dirX = dx / length;
  const dirZ = dz / length;
  const groundA = groundAt(startX, startZ);
  const groundB = groundAt(endX, endZ);
  const piers = [];
  const bents = Math.max(0, Math.round(length / DRY_BENT_SPACING_METERS) - 1);
  let bedY = Math.min(groundA, groundB);
  for (let i = 1; i <= bents; i += 1) {
    const t = i / (bents + 1);
    const ground = groundAt(startX + dx * t, startZ + dz * t);
    const deck = deckA + (deckB - deckA) * t;
    bedY = Math.min(bedY, ground);
    // Bracing starts just above the ground; a bent is only needed where the deck stands clear of it.
    if (deck - ground > 0.6) piers.push({ t, bedY: ground, waterY: ground });
  }
  return {
    kind: 'road', dry: true,
    startX, startZ, endX, endZ,
    midX: (startX + endX) * 0.5, midZ: (startZ + endZ) * 0.5,
    dirX, dirZ, perpX: -dirZ, perpZ: dirX,
    length, span: length, halfWidth,
    groundA, groundB, deckA, deckB,
    archRise: 0,
    waterSurface: NaN,
    bedY,
    piers,
  };
}

/**
 * Dry bridges on graded routes near a bridge cell (world metres). The caller
 * keeps only those whose midpoint the cell owns.
 * shortcut: spans are looked up around each route's nearest point to the cell,
 * so a route looping back past the same cell far along its length is missed there.
 */
export function findDryRouteBridges(minX, minZ, maxX, maxZ, sampler, trails, reachMeters) {
  if (typeof trails?.bridgeSpansNear !== 'function') return [];
  const tileSize = sampler.tileSize;
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  const radius = Math.hypot(maxX - minX, maxZ - minZ) * 0.5 + reachMeters;
  const bridges = [];
  for (const { route, along } of trails.nearbyRoutesInBounds(centerX / tileSize, -centerZ / tileSize, radius / tileSize)) {
    for (const span of trails.bridgeSpansNear(route, along, radius)) {
      const a = trails.pointAt(route, span.startAlong);
      const b = trails.pointAt(route, span.endAlong);
      const bridge = dryBridgeRecord({
        startX: a.x * tileSize, startZ: -a.z * tileSize,
        endX: b.x * tileSize, endZ: -b.z * tileSize,
        deckA: span.deckStart, deckB: span.deckEnd,
        halfWidth: route.halfWidth,
        groundAt: (x, z) => sampler.sampleHeight(x, z),
      });
      if (bridge) bridges.push(bridge);
    }
  }
  return bridges;
}
