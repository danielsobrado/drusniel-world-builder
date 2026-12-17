import { factionOf } from './settlementFaction.js';
import { planToWorld } from '../world/settlements/view/SettlementPlacements.js';

/**
 * Ways down from towns whose people live below the ground: the landmark of a planned
 * town that leads to a city of its own (`settlementEntrances` in instanced-locations.yaml).
 * Reads only towns the settlement view has already planned, and plans none itself.
 */
export class SettlementEntrances {
  /**
   * @param {Record<string, { landmark: string, label: string, reach: number, factions: object[] }>} rules by lore realm
   * @param {() => ?{ sites: Map<unknown, object>, terrainView: object }} readView the settlement view
   */
  constructor(rules, readView) {
    this.rules = rules;
    this.readView = readView;
    this.byPlan = new WeakMap();
  }

  /** A town's entrance in canonical world metres, or null. */
  of({ settlement, plan }, tileSize) {
    let entrance = this.byPlan.get(plan);
    if (entrance === undefined) {
      const realm = plan.profile.hasRegionalIdentity ? plan.profile.identity.loreRealm : null;
      const rule = Object.hasOwn(this.rules, realm) ? this.rules[realm] : null;
      const landmark = rule && plan.buildings.find(({ assetId }) => assetId === rule.landmark);
      entrance = landmark ? Object.freeze({
        ...planToWorld(settlement, tileSize, landmark.x, landmark.z),
        reach: rule.reach,
        label: rule.label.replace('{name}', settlement.name),
        settlement: Object.freeze({ id: settlement.id, name: settlement.name, realm, faction: factionOf(settlement, rule.factions) }),
      }) : null;
      this.byPlan.set(plan, entrance);
    }
    return entrance;
  }

  /** The entrance a canonical point stands in, or null. */
  at(x, z) {
    const view = this.readView();
    if (!view?.enabled) return null;
    const { tileSize } = view.terrainView.worldStore;
    for (const site of view.sites.values()) {
      const entrance = site.plan ? this.of(site, tileSize) : null;
      if (entrance && Math.hypot(entrance.x - x, entrance.z - z) <= entrance.reach) return entrance;
    }
    return null;
  }
}
