import { Frustum, Matrix4, Sphere, Vector3 } from 'three';
import { foliageSources } from './closeSource.js';
import { CloseResidency } from './closeResidency.js';
import { advanceFade, eligible, insertBest, projectedDiameter } from './closeSelection.js';

const TIERS = ['tree', 'shrub', 'ground'];
const enabled = (effects, tier) => tier === 'tree' ? effects.treeDetail : effects.shrubDetail;

export class CloseFoliage {
  constructor(surface, root) {
    this.surface = surface;
    this.root = root;
    this.settings = surface.closeFoliage.settings;
    this.active = new Map();
    this.targets = new Map();
    this.stats = { published: {}, promoted: 0, demoted: 0, transitions: 0, triangles: 0, draws: 0 };
    this.frustum = new Frustum();
    this.matrix = new Matrix4();
    this.sphere = new Sphere();
    this.center = new Vector3();
    this.cameraPosition = new Vector3(Infinity, Infinity, Infinity);
    this.forward = new Vector3();
    this.direction = new Vector3();
    this.observed = new WeakMap();
  }

  restore() {
    for (const batch of this.residency?.cache.values() ?? []) batch.restore();
  }

  update(time, camera) {
    if (!camera?.projectionMatrix || !this.surface.terrainView.renderer) return;
    if (this.residency && !this.residency.current()) this.dispose();
    if (!this.residency) {
      this.residency = new CloseResidency(this.settings, this.root, this.surface.terrainView);
      void this.residency.start();
      return;
    }
    const cache = this.residency;
    if (!cache.index) return;
    const delta = Math.min(0.25, Math.max(0, time - (this.time ?? time)) / 1000);
    this.time = time;
    const budget = this.settings.budget;
    if (!budget.extraDraws || !budget.triangles || !budget.pendingReads) return;
    const sources = [];
    let changed = false;
    for (const row of foliageSources(this.surface)) {
      const { mesh, tier } = row;
      if (!enabled(this.surface.closeFoliage.effects, tier) || !mesh?.parent || !mesh.visible
        || !mesh.count || !mesh.geometry.attributes.instanceDither || !cache.index.has(row.key + ':0')) continue;
      const signature = mesh.instanceMatrix.version + '/' + mesh.count;
      if (this.observed.get(mesh) !== signature) {
        changed = true;
        this.observed.set(mesh, signature);
      }
      sources.push(row);
    }
    const live = new Set(sources.map(r => r.mesh));
    for (const [key, batch] of cache.cache) {
      if (!batch.source.parent) { cache.evict(key); changed = true; }
    }
    camera.getWorldDirection(this.direction);
    if (!this.surface.shouldYieldWork?.()) cache.admit(time, this.surface.publicationBudget);
    if (changed || cache.stats.loaded !== this.loaded || this.cameraPosition.distanceToSquared(camera.position) >= 0.0625
      || this.forward.dot(this.direction) < Math.cos(Math.PI / 36) || camera.projectionMatrix.elements[5] !== this.scale
      || time - (this.lastScan ?? -Infinity) >= 500) {
      this.scan(sources, time, camera);
    }
    this.publish(delta, live);
  }

  scan(sources, time, camera) {
    const cache = this.residency;
    this.loaded = cache.stats.loaded;
    this.lastScan = time;
    this.cameraPosition.copy(camera.position);
    this.forward.copy(this.direction);
    this.scale = camera.projectionMatrix.elements[5];
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem, camera.reversedDepth);
    const candidates = { tree: [], shrub: [], ground: [] };
    const prefetch = [];
    for (const row of sources) {
      const { mesh, tier, key } = row;
      const limits = this.settings.tiers[tier];
      if (!limits.count) continue;
      mesh.updateWorldMatrix(true, false);
      const geometry = mesh.geometry;
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      const dither = geometry.attributes.instanceDither;
      if (mesh.boundingSphere && this.sphere.copy(mesh.boundingSphere).applyMatrix4(mesh.matrixWorld)
        .distanceToPoint(camera.position) > limits.prefetch) continue;
      for (let slot = 0; slot < mesh.count; slot++) {
        if (Math.abs(dither.getX(slot)) !== 1) continue;
        mesh.getMatrixAt(slot, this.matrix);
        this.matrix.premultiply(mesh.matrixWorld);
        const sphere = this.sphere.copy(geometry.boundingSphere).applyMatrix4(this.matrix);
        const distance = Math.max(0, sphere.distanceToPoint(camera.position));
        if (distance > limits.prefetch || !(sphere.radius > 0) || !this.frustum.intersectsSphere(sphere)) continue;
        const depth = -this.center.copy(sphere.center).applyMatrix4(camera.matrixWorldInverse).z;
        const pixels = projectedDiameter(sphere.radius, depth, camera);
        const seed = dither.getY(slot);
        const id = key + '/' + seed + '/' + slot;
        const variant = Math.floor(seed * 65536) & 1;
        const resident = this.active.has(id);
        const rank = pixels / limits.pixels[0] * (resident ? 1.15 : 1);
        const candidate = { id, row, slot, seed, rank, distance, variant, batchKey: key + ':' + variant };
        insertBest(prefetch, candidate, this.settings.budget.extraDraws * 4);
        if (eligible(limits, pixels, distance, resident)) insertBest(candidates[tier], candidate, limits.count);
      }
    }
    const wanted = new Set();
    for (const entry of prefetch) {
      if (wanted.has(entry.batchKey)) continue;
      wanted.add(entry.batchKey);
      cache.request(entry.row, entry.variant, time);
    }
    this.targets.clear();
    const priority = TIERS.flatMap(t => candidates[t]).sort((a,b) => b.rank - a.rank || a.distance - b.distance || a.id.localeCompare(b.id));
    for (const entry of priority) {
      const batch = cache.cache.get(entry.batchKey);
      if (batch?.source === entry.row.mesh && batch.ready()) this.targets.set(entry.id, { ...entry, batch });
    }
  }

  publish(delta, live) {
    const { tiers, budget } = this.settings, cache = this.residency;
    const draws = new Set(), counts = { tree: 0, shrub: 0, ground: 0 };
    let triangles = 0, transitions = 0;
    for (const batch of cache.cache.values()) batch.pinned = false;
    const next = new Map();
    const consider = (entry, prior) => {
      const { id, row, batch, slot, seed } = entry;
      const tier = row.tier, mesh = row.mesh;
      if (!live.has(mesh) || cache.cache.get(entry.batchKey) !== batch || slot >= mesh.count
        || mesh.geometry.attributes.instanceDither.getY(slot) !== seed) return;
      const target = this.targets.has(id);
      const progress = advanceFade(prior, target, delta, budget.transitionSeconds);
      if (progress === 0 || counts[tier] >= tiers[tier].count) return;
      if (!draws.has(batch) && draws.size >= budget.extraDraws) return;
      // The base batch still submits its masked vertices. Charge all additional triangles.
      const cost = batch.record.triangles;
      if (triangles + cost > budget.triangles || cost - batch.record.baseTriangles > tiers[tier].extraTriangles) return;
      if (!batch.append(slot, progress)) return;
      counts[tier]++;
      triangles += cost;
      draws.add(batch);
      batch.pinned = true;
      if (progress < 1) transitions++;
      if (!prior) this.stats.promoted++;
      next.set(id, { ...entry, progress });
    };
    for (const entry of this.active.values()) consider(entry, entry.progress);
    for (const entry of this.targets.values()) if (!this.active.has(entry.id)) consider(entry, 0);
    for (const id of this.active.keys()) if (!next.has(id)) this.stats.demoted++;
    for (const batch of draws) batch.publish();
    this.active = next;
    Object.assign(this.stats, cache.stats, { published: counts, draws: draws.size, triangles, transitions });
  }

  dispose() {
    this.residency?.dispose();
    this.residency = null;
    this.targets.clear();
    this.active.clear();
    this.observed = new WeakMap();
  }
}
