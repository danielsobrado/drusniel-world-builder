/**
 * One material for every settlement variant that would otherwise build an
 * equal one. A style's 48 building variants ask the workshop for 336
 * materials, of which 13–15 differ (2026-12-02 count): the plaster of every
 * rendered house, the roof of every slate one, and so on. Sharing them lets
 * the draw groups (SettlementDrawGroups) merge every variant's draws of one
 * material, and spares building the same shader again.
 *
 * Two workshop materials are equal when every property is: colours and
 * scalars by value, textures by their image source. A procedural texture is
 * made per recipe seed, so a material carrying one never matches another.
 */

function signatureValue(value) {
  if (value === null || typeof value !== 'object') return typeof value === 'function' ? undefined : value;
  if (value.isColor) return value.getHexString();
  if (value.isVector2 || value.isVector3 || value.isEuler) return value.toArray();
  if (value.isTexture) {
    return [value.source.uuid, value.channel, value.wrapS, value.wrapT, value.colorSpace,
      ...value.offset.toArray(), ...value.repeat.toArray(), value.rotation, ...value.center.toArray()];
  }
  if (value.isNode) return 'node';
  if (Object.getPrototypeOf(value) === Object.prototype) return JSON.stringify(value);
  return null;
}

/**
 * Everything that decides how a workshop material draws once a settlement has
 * graded it, or null when it holds something not compared here (never shared).
 *
 * @param {object} material a workshop material, before settlement decoration
 * @param {string} slot its material family
 * @param {boolean} plastered whether the recipe's walls are rendered (SettlementGrade)
 */
export function workshopMaterialSignature(material, slot, plastered) {
  const fields = [slot, slot === 'mortar' ? plastered : null, material.type];
  for (const key of Object.keys(material).sort()) {
    if (key === 'uuid' || key === 'id' || key === 'name' || key === 'version' || key.startsWith('_')) continue;
    const value = signatureValue(material[key]);
    if (value === null && material[key] !== null) return null;
    if (value !== undefined) fields.push(key, value);
  }
  return JSON.stringify(fields);
}

export class SettlementMaterialCanon {
  constructor() {
    /** signature → { material, users: Set } */
    this.entries = new Map();
    this.claims = new Map();
  }

  /**
   * The materials one variant draws with: each a shared equal one where there
   * is one. `fresh` lists those seen for the first time; only they still need
   * the settlement's decoration.
   *
   * @param {object} owner the pool entry; `release(owner)` drops its claims
   * @param {Record<string, object>} materials workshop materials by slot
   * @param {boolean} plastered
   */
  adopt(owner, materials, plastered) {
    const shared = {};
    const fresh = {};
    const unshared = [];
    for (const [slot, material] of Object.entries(materials)) {
      const base = workshopMaterialSignature(material, slot, plastered);
      const scope = owner.finishScopes?.[slot];
      const signature = base && scope ? JSON.stringify([scope, base]) : base;
      const known = signature === null ? null : this.entries.get(signature);
      if (known) {
        this.claim(owner, signature, known);
        shared[slot] = known.material;
        if (material !== known.material) material.dispose();
        continue;
      }
      if (signature !== null) {
        const entry = { material, users: new Set() };
        this.entries.set(signature, entry);
        this.claim(owner, signature, entry);
      } else unshared.push(material);
      shared[slot] = material;
      fresh[slot] = material;
    }
    return { materials: shared, fresh, unshared };
  }

  /** A fixed recipe whose only varying input is an immutable surface set. */
  acquire(owner, key, create) {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { material: create(), users: new Set() };
      this.entries.set(key, entry);
    }
    this.claim(owner, key, entry);
    return entry.material;
  }

  claim(owner, signature, entry) {
    entry.users.add(owner);
    let signatures = this.claims.get(owner);
    if (!signatures) this.claims.set(owner, signatures = new Set());
    signatures.add(signature);
  }

  release(owner) {
    const signatures = this.claims.get(owner);
    if (!signatures) return;
    this.claims.delete(owner);
    for (const signature of signatures) {
      const entry = this.entries.get(signature);
      if (entry?.users.delete(owner) && entry.users.size === 0) {
        this.entries.delete(signature);
        entry.material.dispose?.();
      }
    }
  }

  clear() {
    for (const entry of this.entries.values()) entry.material.dispose?.();
    this.entries.clear();
    this.claims.clear();
  }
}
