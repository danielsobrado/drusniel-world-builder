import { terrainBakeLabKey } from '../materials/TerrainBakeLabCache.js';
import { encodePreparedPlacement, decodePreparedPlacement } from './PreparedPlacementLabCodec.js';

export class PreparedPlacementLabCache {
  constructor(transport) {
    this.transport = transport;
    this.active = true;
    this.stats = { hits: 0, misses: 0, stored: 0, rejected: 0, errors: 0 };
  }

  async build(request, fallback, current) {
    let key;
    try {
      key = await terrainBakeLabKey(request);
      if (this.active && current()) {
        const record = await this.transport({ operation: 'get', key });
        if (typeof record === 'string' && this.active && current()) {
          try {
            const page = decodePreparedPlacement(record, request);
            this.stats.hits++;
            return page;
          } catch { this.stats.rejected++; }
        }
        this.stats.misses++;
      }
    } catch { this.stats.errors++; }
    if (!current()) throw Object.assign(new Error('Placement request superseded.'), { cancelled: true });
    const page = await fallback();
    if (key && this.active && current()) {
      try {
        const record = encodePreparedPlacement(page);
        // Check the serialized representation before publishing it.
        decodePreparedPlacement(record, request);
        if (await this.transport({ operation: 'put', key, record })) this.stats.stored++;
      } catch { this.stats.errors++; }
    }
    return page;
  }

  dispose() { this.active = false; }
}
