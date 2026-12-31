import { resolveRealmCrosswalk } from '../../../worldIdentity/PlaceIdentityResolver.js';
import { resolveCultureEntry } from '../../../worldIdentity/VisualIdentityCatalog.js';

// The same settlement crosswalk as towns. Influence falls to the neutral woodland outside the local catchment.
export class ForestRegions {
  constructor({ radius, profiles, override }) {
    if (!(Number.isFinite(radius) && radius >= 32) || !profiles.village || (override && !Object.hasOwn(profiles, override))) {
      throw new Error('Invalid living forest regional profile');
    }
    for (const row of Object.values(profiles)) {
      if (row.length !== 4 || !row.every(n => Number.isFinite(n) && Math.abs(n) <= 1)) {
        throw new Error('Invalid regional forest coefficients');
      }
    }
    this.radius = radius;
    this.profiles = profiles;
    this.override = override && profiles[override];
    this.buckets = new Map();
  }

  sync(store) {
    const settlements = store.generator?.source?.settlements;
    if (settlements === this.source && store.tileSize === this.tileSize) return;
    this.source = settlements;
    this.tileSize = store.tileSize;
    this.buckets.clear();
    if (this.override) return;
    for (const town of settlements ?? []) {
      const cultureEntry = resolveCultureEntry(town.culture ?? town.cultureKey) ?? { defaultRealm: 'village' };
      const realm = !town.loreRealm && !town.stateName && !town.provinceName && !town.province && cultureEntry.defaultRealm === 'village'
        ? 'village' : resolveRealmCrosswalk({ settlement: town, cultureEntry }).loreRealm;
      const x = town.cellX * store.tileSize, z = -town.cellZ * store.tileSize;
      const key = Math.floor(x / this.radius) + ':' + Math.floor(z / this.radius);
      if (!this.buckets.has(key)) this.buckets.set(key, []);
      this.buckets.get(key).push({ x, z, row: this.profiles[realm] ?? this.profiles.village });
    }
  }

  standKey(rx, rz, span) {
    if (this.override) return { warmth: this.override[3] };
    const sites = [];
    const x0 = Math.floor(rx * span / this.radius) - 1;
    const x1 = Math.floor((rx + 1) * span / this.radius) + 1;
    const z0 = Math.floor(-(rz + 1) * span / this.radius) - 1;
    const z1 = Math.floor(-rz * span / this.radius) + 1;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const bucket = this.buckets.get(x + ':' + z);
      if (bucket) for (const site of bucket) sites.push([site.x, site.z, site.row[3]]);
    }
    return { radius: this.radius, warmth: this.profiles.village[3], sites };
  }

  sample(x, z, out) {
    if (this.override) return this.override;
    const cx = Math.floor(x / this.radius), cz = Math.floor(z / this.radius);
    let total = 0;
    out.fill(0);
    for (let j = cz - 1; j <= cz + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
      const sites = this.buckets.get(i + ':' + j);
      if (!sites) continue;
      for (const site of sites) {
        const d2 = ((x - site.x) ** 2 + (z - site.z) ** 2) / (this.radius * this.radius);
        if (d2 >= 1) continue;
        const weight = (1 - d2) ** 2;
        total += weight;
        for (let k = 0; k < 4; k++) out[k] += site.row[k] * weight;
      }
    }
    for (let k = 0; k < 4; k++) out[k] = out[k] / Math.max(1, total) + this.profiles.village[k] * Math.max(0, 1 - total);
    return out;
  }
}
