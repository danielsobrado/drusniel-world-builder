import { StylizedBushView } from '../../../src/editor/stylized/StylizedBushView.js';
import { StylizedChunkRevisionTracker } from '../../../src/editor/stylized/StylizedChunkRevisionTracker.js';
import { StylizedRockView } from '../../../src/editor/stylized/StylizedRockView.js';
import { TreeManifestStore, createPathClearanceField } from '../../../src/editor/stylized/TreeManifestStore.js';
import { ScatterClusterField } from '../../../src/editor/stylized/forest/ScatterClusterField.js';
import { resolveForestSeed } from '../../../src/editor/stylized/forest/ForestRuntimeConfig.js';
import { staticWaterAt } from '../../../src/editor/water/StaticWaterSample.js';
import { buildingEntry, SETTLEMENT_BUILDINGS } from '../../../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { rect, rectContains } from '../../../src/editor/world/settlements/SettlementGeometry.js';

/** Trunk at scale 1 (UnderstoryClearance), and metres of water a trunk may stand in. */
const TRUNK = 0.58, WET_FEET = 0.15;

/** The game's own trees, rocks and bushes over a sample of chunks: what stands in a town's things, on a road or under water. */
export function auditScatter({ world, field, tileSize, worldStore, terrainView, surface }, tally, SITES) {
  const metres = terrainView.chunkWorldSize;
  for (const key of ['trees', 'rocks', 'bushes']) surface[key].tileIds = new Set(surface[key].tileIds);
  const revisionTracker = new StylizedChunkRevisionTracker({ worldStore });
  const rocks = new StylizedRockView({ terrainView, config: surface, revisionTracker });
  rocks.prototypes = [[]];
  rocks.prototypeIndexForRoll = () => 0;
  rocks.prototypeFootprints = [null];
  const trees = new TreeManifestStore({ terrainView, config: surface, revisionTracker, prototypeCount: 1 });
  const bushes = new StylizedBushView({ terrainView, config: surface, revisionTracker, forestFieldProvider: () => trees.forestField });
  bushes.prototypes = [[]];
  bushes.prototypeIndexForRoll = () => 0;
  // The views build these with their first model; here there are none to load.
  for (const [view, kind, seedOffset] of [[rocks, 'rock', 0x52f1], [bushes, 'bush', 0x1b57]]) {
    view.clusterField = new ScatterClusterField({ kind, seed: resolveForestSeed(worldStore), seedOffset,
      heightAt: terrainView.getCanonicalHeight, slopeSampleDistance: surface.trees.habitat?.slopeSampleDistance ?? 4, config: surface[`${kind}${kind === 'bush' ? 'es' : 's'}`] });
    view.pathClearance = createPathClearanceField(terrainView, surface);
  }

  const finish = (step, what) => {
    for (let tries = 0; tries < 500; tries += 1) { const done = step(); if (done) return done; }
    throw new Error(`${what} never finished`);
  };
  const rockChunk = (x, z) => finish(() => {
    rocks.manifestStore.step({ chunkX: x, chunkZ: z, key: `${x}:${z}`, priority: 0 }, () => false);
    return rocks.manifestStore.get(x, z);
  }, `rocks ${x}:${z}`);

  /** Everything a settlement stands on this ground near a point, in plan space. */
  function townAt(x, z) {
    const cellX = x / tileSize, cellZ = -z / tileSize, hits = [];
    for (const entry of field.candidates(cellX, cellZ)) {
      const { plan } = field.ensurePlan(entry), [px, pz] = field.local(entry, cellX, cellZ);
      hits.push({ plan, px, pz });
    }
    return hits;
  }
  const footprintOf = prop => (Object.hasOwn(SETTLEMENT_BUILDINGS, prop.kind) ? buildingEntry(prop.kind, prop.variant).footprint : prop.scale ? [prop.scale, prop.scale] : null);

  const count = (kind, fault, placement) => tally.add(`${kind} · ${fault}`, `${placement.x.toFixed(0)},${placement.z.toFixed(0)}`);

  function inspect(kind, placement, radius) {
    const { x, z } = placement;
    count(kind, 'all', placement);
    for (const { plan, px, pz } of townAt(x, z)) {
      if (plan.buildings.some(b => rectContains(rect(b.x, b.z, b.width, b.depth, b.yaw), px, pz, radius))) count(kind, 'in a building', placement);
      if (plan.fields.some(f => rectContains(rect(f.x, f.z, f.width, f.depth, f.yaw), px, pz, 0))) count(kind, 'in a farm field', placement);
      const prop = plan.props.find(p => { const size = footprintOf(p); return size && rectContains(rect(p.x, p.z, ...size, p.yaw), px, pz, radius); });
      if (prop) count(kind, `in town furniture (${prop.kind})`, placement);
      if (plan.squares.some(s => Math.hypot(px - s.x, pz - s.z) < s.radius + radius)) count(kind, 'in a square', placement);
    }
    const water = staticWaterAt(terrainView, x, z);
    if (water?.kind && water.depth > WET_FEET) count(kind, `under water (${water.kind})`, placement);
    if (worldStore.getTile(Math.floor(x / tileSize), Math.floor(-z / tileSize)) === surface.path.tileId) count(kind, 'on a road', placement);
  }

  /** Chunks to look at: round towns, along rivers and coasts, on roads and in open country. */
  function sites() {
    const chosen = new Map();
    const add = (label, x, z) => {
      const key = `${Math.floor(x / metres)}:${Math.floor(-z / metres)}`;
      if (!chosen.has(key)) chosen.set(key, label);
    };
    const towns = field.entries.filter((_, index) => index % Math.ceil(field.entries.length / SITES) === 0);
    for (const { settlement } of towns) {
      const { plan } = field.ensurePlan(field.findById(settlement.id));
      const x = settlement.cellX * tileSize, z = -settlement.cellZ * tileSize, { radius } = plan.profile;
      for (const angle of [0, 2.1, 4.2]) add('town edge', x + Math.cos(angle) * radius * 0.95, z + Math.sin(angle) * radius * 0.95);
      for (const { x: fx, z: fz } of plan.fields.slice(0, 3)) add('farm', x + fx, z - fz);
    }
    const b = world.baseTerrain.bounds;
    const found = { shore: 0, road: 0, open: 0 };
    for (let index = 1; index < 60000 && Object.values(found).some(n => n < SITES * 4); index += 1) {
      const u = (index * 0.754877666) % 1, v = (index * 0.569840291) % 1;
      const x = (b.minCellX + u * b.widthCells) * tileSize, z = -(b.minCellZ + v * b.heightCells) * tileSize;
      const tileAt = (dx, dz) => worldStore.getTile(Math.floor((x + dx) / tileSize), Math.floor(-(z + dz) / tileSize));
      const around = [tileAt(0, 0), tileAt(40, 0), tileAt(-40, 0), tileAt(0, 40), tileAt(0, -40)];
      const label = around[0] === 0 ? null : around.includes(0) ? 'shore' : around.includes(surface.path.tileId) ? 'road' : 'open';
      if (!label || found[label] >= SITES * 4) continue;
      found[label] += 1;
      add(label, x, z);
    }
    return chosen;
  }

  const chosen = sites(), where = {};
  for (const [key, label] of chosen) {
    const [cx, cz] = key.split(':').map(Number);
    where[label] = (where[label] ?? 0) + 1;
    for (let dz = -2; dz <= 2; dz += 1) for (let dx = -2; dx <= 2; dx += 1) rockChunk(cx + dx, cz + dz);
    const stones = rockChunk(cx, cz), near = [];
    for (let dz = -1; dz <= 1; dz += 1) for (let dx = -1; dx <= 1; dx += 1) near.push(...rockChunk(cx + dx, cz + dz));
    const trunks = finish(() => trees.build(cx, cz, rocks), `trees ${key}`);
    const shrubs = finish(() => bushes.tryManifest(cx, cz, rocks), `bushes ${key}`);
    for (const tree of trunks) {
      inspect('tree', tree, TRUNK * tree.scale);
      if (near.some(rock => Math.hypot(rock.x - tree.x, rock.z - tree.z) < rock.radius * 0.6 + TRUNK * tree.scale)) count('tree', 'in a rock', tree);
    }
    for (const rock of stones) inspect('rock', rock, rock.radius * 0.6);
    for (const bush of shrubs) {
      inspect('bush', bush, 0.3);
      if (trunks.some(tree => Math.hypot(tree.x - bush.x, tree.z - bush.z) < TRUNK * tree.scale)) count('bush', 'in a trunk', bush);
      if (near.some(rock => Math.hypot(rock.x - bush.x, rock.z - bush.z) < rock.radius * 0.6)) count('bush', 'in a rock', bush);
    }
  }
  return where;
}
