import { identityOf } from '../meadow/MeadowSharedGroundInputs.js';
import { FOREST_FLOOR_CANOPY_SAMPLES as samples } from '../forestFloorTexture.js';
import { livingAtSlot, paintSky, paintDeposits } from './LivingForest.js';

function snapshot(view, descriptor, lists, settings, groveSpacingFactor) {
  const { chunkX, chunkZ } = descriptor;
  const span = view.chunkWorldSize;
  const field = view.treeView.manifestStore.forestField;
  const stride = view.forestRegions ? 5 : 3;
  const climate = new Float32Array(samples * samples * stride);
  const scratch = view.forestRegions ? new Float32Array(4) : null;
  const store = view.terrainView.worldStore;
  view.forestRegions?.sync(store);
  const road = view.config.path?.tileId;
  for (let j = 0; j < samples; j++) for (let i = 0; i < samples; i++) {
    const x = (chunkX + i / (samples - 1)) * span, z = -(chunkZ + j / (samples - 1)) * span;
    const h = field.sample(x, z);
    const offset = (j * samples + i) * stride;
    climate[offset] = h.moisture ?? (Number.isFinite(h.waterDistance)
      ? Math.max(settings.dryMoisture, 1 - h.waterDistance / settings.bankReach) : settings.dryMoisture);
    climate[offset + 1] = Math.min(1, Math.max(0, h.slope ?? 0));
    climate[offset + 2] = (road != null && h.tileId === road)
      || store.generator?.keepsClear?.(Math.floor(x / store.tileSize), Math.floor(-z / store.tileSize)) ? 1 : 0;
    if (scratch) {
      const row = view.forestRegions.sample(x, z, scratch);
      climate[offset] += row[0];
      climate[offset + 3] = row[1];
      climate[offset + 4] = row[2];
    }
  }
  const trees = [];
  for (const list of lists) for (const t of list) {
    const scale = t.heightScale ?? t.scale ?? 1;
    const crown = t.ageClass === 'dead' ? 0 : (t.spacingRadius ?? 0) / groveSpacingFactor(t.x, t.z);
    const root = settings.rootReach * scale;
    const reach = Math.max(crown, root) + settings.skyReach + span / (settings.size - 1);
    if (Math.abs(t.x - descriptor.centerWorldX) > span / 2 + reach
      || Math.abs(t.z - descriptor.centerWorldZ) > span / 2 + reach) continue;
    if (reach > span) throw new RangeError('Living forest influence exceeds the tree manifest halo');
    trees.push({ x: t.x, z: t.z, crown, root, maturity: Math.min(1, scale / settings.matureScale) });
  }
  return { chunkX, chunkZ, span, trees, climate, stride, samples, settings };
}

// One in-flight tile, one published pair per resident terrain slot. Never request trees from scatter.
export class LivingForestCache {
  constructor(settings, groveSpacingFactor) {
    if (![64, 128].includes(settings.size) || !Number.isInteger(settings.schema)
      || ![settings.skyReach, settings.bankReach, settings.rootReach, settings.matureScale].every(x => Number.isFinite(x) && x > 0)
      || ![settings.opacity, settings.skyMix, settings.slopeShelter, settings.windShelter, settings.dryMoisture,
        settings.occlusion, settings.bounce, ...['recovery', 'thinning', 'roots', 'flowers', 'ferns'].map(key => settings.distribution?.[key])].every(x => Number.isFinite(x) && x >= 0 && x <= 1)) {
      throw new Error('Invalid trees.forestFloor.living settings');
    }
    validateExperiments(settings);
    this.settings = settings;
    this.groveSpacingFactor = groveSpacingFactor;
    this.scan = new Map();
    this.epoch = 0;
    this.settled = { epoch: 0, world: undefined, tiles: new Map() };
    this.lists = [];
    console.info('Living forest', { schema: settings.schema, size: settings.size, profile: settings.profile });
  }

  beginScan() {
    this.scan.clear();
    this.wanted = false;
    if (this.pending?.tile && !this.pending.slot.descriptor) this.pending = null;
  }

  /**
   * After a scan of every slot: once no tile is wanted and no tree manifest is queued, hand the whole
   * set to the layers that place by it. Each tile reaches nine chunks, so following them one by one
   * placed every chunk's plants again and again while the land loaded.
   */
  endScan(view) {
    const world = view.terrainView.worldStore?.worldStateEpoch;
    if (this.settled.epoch === this.epoch && this.settled.world === world) return;
    if (this.wanted || this.pending || view.treeView.manifestStore.queue?.size > 0) return;
    const tiles = new Map();
    for (const slot of view.terrainView.slots) {
      const tile = livingAtSlot(slot);
      if (tile) tiles.set(`${slot.descriptor.chunkX}:${slot.descriptor.chunkZ}`, tile);
    }
    this.settled = { epoch: this.epoch, world, tiles };
  }

  /** The settled tiles of a chunk and its neighbours, by chunk; none of another world's. */
  settledAround(chunkX, chunkZ, world) {
    const around = new Map();
    if (this.settled.world !== world) return around;
    for (let z = chunkZ - 1; z <= chunkZ + 1; z++) for (let x = chunkX - 1; x <= chunkX + 1; x++) {
      const tile = this.settled.tiles.get(`${x}:${z}`);
      if (tile) around.set(`${x}:${z}`, tile);
    }
    return around;
  }

  release(slot) {
    if (!slot.livingForest) return;
    slot.livingForest = null;
    this.epoch++;
  }

  fail(error) {
    console.error('Living forest worker unavailable, using habitat fallback', error);
    this.worker?.terminate();
    this.pending = null;
    this.failed = true;
  }

  request(view, slot, signature) {
    const { descriptor, page, pageRevision } = slot;
    if (this.pending || this.failed || !page || slot.loading) return;
    if (view.preparedPlacement && !view.preparedPlacement.ensureChunk(descriptor.chunkX, descriptor.chunkZ, 1, 0)) return;
    try {
      if (!this.worker) {
        this.worker = new Worker(new URL('./livingForest.worker.js', import.meta.url), { type: 'module' });
        this.worker.onmessage = ({ data }) => { if (this.pending) this.pending.tile = data; };
        this.worker.onerror = event => this.fail(event.message);
        this.worker.onmessageerror = event => this.fail(event);
      }
      const input = snapshot(view, descriptor, this.lists, this.settings, this.groveSpacingFactor);
      this.pending = { slot, page, revision: pageRevision, signature, key: descriptor.key };
      this.worker.postMessage(input, [input.climate.buffer]);
    } catch (error) {
      this.fail(error);
    }
  }

  update(view, slot, field) {
    const { descriptor, page, pageRevision } = slot;
    const store = view.treeView.manifestStore;
    const { chunkX, chunkZ } = descriptor;
    const job = this.pending;
    this.lists.length = 0;
    let signature = null;
    if (!this.failed && page && !slot.loading && store.peek(chunkX, chunkZ)) {
      for (let z = chunkZ - 1; z <= chunkZ + 1; z++) for (let x = chunkX - 1; x <= chunkX + 1; x++) {
        const key = `${x}:${z}`;
        if (!this.scan.has(key)) this.scan.set(key, store.get(x, z, view.rockView, false));
        const list = this.scan.get(key);
        if (list) this.lists.push(list);
      }
      if (this.lists.length === 9) {
        signature = [this.settings.schema, this.settings.size, this.settings.profile, descriptor.key,
          pageRevision, identityOf(page), identityOf(field),
          view.forestRegions ? identityOf(view.terrainView.worldStore.generator?.source?.settlements) : '',
          view.revisionTracker.signature(chunkX, chunkZ, 1), ...this.lists.map(identityOf)].join('|');
      }
    }
    if (job?.slot === slot && job.tile) {
      this.pending = null;
      if (signature && job.signature === signature) {
        const { tile, key, revision } = job;
        slot.livingForest = { tile, key, revision, page, signature };
        this.epoch++;
      }
    }
    if (slot.livingForest && slot.livingForest.signature !== signature) {
      this.release(slot);
    }
    if (signature && !slot.livingForest) {
      this.wanted = true;
      this.request(view, slot, signature);
    }
    return livingAtSlot(slot);
  }

  paint(slot, tile) {
    if (tile && this.settings.substrate?.enabled) {
      paintDeposits(slot.forestFloorPixels, slot.forestFloorSize, tile, this.settings.substrate.deposit);
    }
    if (tile && this.settings.lighting) paintSky(slot.forestFloorPixels, slot.forestFloorSize, tile);
  }

  dispose() {
    this.worker?.terminate();
    this.pending = null;
    this.lists.length = 0;
    this.scan.clear();
    this.settled.tiles.clear();
  }
}

function validateExperiments({ substrate, competition, atmosphere, distant }) {
  function unit(settings, keys) {
    for (const key of keys) {
      const value = settings[key];
      if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error(`Invalid living forest ${key}`);
    }
  }
  function range(pair) {
    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(Number.isFinite)
        || pair[0] < 0 || pair[0] >= pair[1]) throw new Error('Invalid living forest fade');
  }
  if (distant?.enabled) {
    unit(distant, ['hysteresis', 'densityShade']);
    if (!Number.isFinite(distant.coarseErrorPixels) || distant.coarseErrorPixels <= 0) {
      throw new Error('Invalid living forest proxy threshold');
    }
  }
  if (substrate?.enabled) {
    unit(substrate, ['strength', 'deposit', 'roughness', 'relief']);
    range(substrate.fade);
    if (!Array.isArray(substrate.needleTiles) || !substrate.needleTiles.every(Number.isInteger)) throw new Error('Invalid living forest needle tiles');
  }
  if (substrate?.debris) unit(substrate, ['deadwoodOpen', 'slopeLimit']);
  if (competition?.enabled) {
    unit(competition, ['lean', 'asymmetry', 'wind']);
    if (!(competition.radius > 0)) throw new Error('Invalid living forest competition radius');
  }
  if (atmosphere?.enabled) {
    unit(atmosphere, ['haze', 'shafts', 'pollen']);
    range(atmosphere.heightFade);
    if (!(atmosphere.cutDistance > 0 && atmosphere.responseSeconds > 0)) throw new Error('Invalid forest atmosphere response');
  }
}
