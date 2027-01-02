import { frame } from '../../../../config/FrameArchitecture.js';
import { approachDistance, demandPriority } from './TownDemand.js';
import { InstanceLodRows } from '../../../stylized/lod/InstanceLodRows.js';
import { InstanceAnchor } from '../../../stylized/lod/InstanceAnchor.js';
import { publishSettlementRows } from './SettlementRowPublication.js';
import { PerfCounters } from '../../../performance/qa/PerfCounters.js';
import { encodeFade, fadeEndsAt, fadeValue, retargetFade } from '../../../stylized/lod/timedFade.js';
import { placementDistrictKey } from './SettlementDistrictLod.js';
import { placementGridFor } from './SettlementPlacementGrid.js';

const SLICE = 32;
/** Metres the camera moves before far cells outside the near transition ring are revisited. */
const FAR_CELL_REFRESH_METRES = 24;
let passes = 0;
/**
 * How far the camera may turn (unit-vector change, ~15°) or move (metres) from
 * where a pass started before that pass no longer says what is in view. A city's
 * pass spans hundreds of frames; when any camera motion voided it, a walk through
 * one never handed its massing over to the houses. A move alone is only stale
 * once the pass re-checking it has ended: a run outpaced a city's pass, and the
 * massing flashed back over a town still fully drawn (2026-12-01).
 */
const COVERAGE_TURN = 0.25, COVERAGE_METRES = 80;

function cameraDrifted(then, now, checking) {
  if (!then) return true;
  const a = then.elements, b = now.elements;
  for (let index = 0; index < 12; index += 1) if (Math.abs(a[index] - b[index]) > COVERAGE_TURN) return true;
  return !checking && Math.hypot(a[12] - b[12], a[13] - b[13], a[14] - b[14]) > COVERAGE_METRES;
}

/** Whether a site's last coverage no longer says what is in view: it needs a full pass. */
export function settlementCoverageStale(view, site) {
  const coverage = site?.buildingCoverage;
  return Boolean(coverage?.complete && view.cameraMatrix && cameraDrifted(coverage.camera, view.cameraMatrix, false));
}

/** How many of a site's placements draw `key`; counted once per site. */
export function settlementKeyCount(site, key) {
  if (!site.keyCounts) {
    site.keyCounts = new Map();
    for (const placement of site.placements ?? []) site.keyCounts.set(placement.key, (site.keyCounts.get(placement.key) ?? 0) + 1);
  }
  return site.keyCounts.get(key) ?? 0;
}

/**
 * Whether the latest selection wants no house of `key` in `band`: its empty meshes are then right, not missing. Coverage
 * lists what was in view when its pass began, and a house that has left the view since brought its district's stand-in
 * boxes back, over the very house the player stood in (2027-01-02).
 */
export function settlementBandEmptied(view, key, band) {
  return view.rows?.get(key)?.storage.buckets[band].length === 0;
}

/**
 * Whether the houses in view stand in for their silhouettes. Only their own meshes count:
 * waiting for the whole site's rooms and streets as well kept a city in stand-in boxes for minutes.
 */
function coverageDrawn(view, site, coverage) {
  if (!site?.surfaces || !coverage?.complete
      || (view.cameraMatrix && cameraDrifted(coverage.camera, view.cameraMatrix, Boolean(view.selectionJob)))) return false;
  for (const [key, bands] of coverage.required) {
    const entry = view.pool.get(key);
    if (!entry) return false;
    for (const band of bands) {
      if (settlementBandEmptied(view, key, band)) continue;
      const tier = entry[band];
      const active = tier?.publication?.previous ?? tier;
      if (!active || active.publication || !active.meshes.every(mesh => mesh.parent === view.root && mesh.visible && mesh.count > 0)) return false;
    }
  }
  return true;
}

export function settlementSiteDrawn(view, site) {
  return coverageDrawn(view, site, site?.buildingCoverage);
}

export function settlementDistrictDrawn(view, site, key) {
  if (site?.districtTargets?.has(key)) return false;
  return coverageDrawn(view, site, site?.districtCoverage?.get(key));
}

/** Bounded classification and row publication. Unvisited placements keep their
 * last complete instance; no whole-town buffer comparison on every fade frame. */
export function* settlementSelectionJob(view, focus, timestamp, settings, budget = null, options = {}) {
  // Rows remember the pass that last saw each id: a per-pass set of ids was garbage on every placement.
  const pass = ++passes, pending = new Map(), pendingSents = new Map();
  const ahead = frame.townPredict ? view.predictedFocus : null;
  const speed = ahead ? Math.hypot(ahead.x - focus.x, ahead.z - focus.z) / frame.town.lookaheadSeconds : 0;
  const lead = Math.min(frame.town.approachMargin, speed * (view.pool.streetWait?.p95 ?? 0) / 1000);
  const camera = view.cameraMatrix?.clone() ?? null;
  const forceFull = options.fullPass !== false;
  const farRefreshMetres = settings.farCellRefreshMetres ?? FAR_CELL_REFRESH_METRES;
  let fading = false, settlesAt = 0, shown = 0, buildings = 0, props = 0, units = 0, allFullPass = true, publicationFailed = false;
  const flush = function* () {
    // Every ready key is flushed each slice, mostly with no changes: yielding for
    // those stretched a city's pass over seconds, so its coverage was always stale.
    for (const [key, changes] of pending) {
      if (!(yield* publishSettlementRows(view, key, changes, budget))) {
        for (const sent of pendingSents.get(key) ?? []) sent.rows = null;
        view.dirty = true;
        publicationFailed = true;
      }
      pendingSents.delete(key);
      pending.delete(key);
      if (changes.size) yield;
    }
  };
  try {
    for (const site of view.sites.values()) {
      if (!site.surfaces) continue;
      publicationFailed = false;
      const placements = site.placements ?? [];
      const siteFullPass = forceFull
        || !site.buildingCoverage?.complete
        || (site.districtEnabled && !site.districtCoverage)
        || !site.lastFullFocus
        || Math.hypot(focus.x - site.lastFullFocus.x, focus.z - site.lastFullFocus.z) >= farRefreshMetres;
      if (!siteFullPass) allFullPass = false;
      const coverage = siteFullPass ? { camera, complete: Boolean(site.placements), required: new Map() } : null;
      const districtCoverage = siteFullPass && site.districtEnabled ? new Map() : null;
      const source = { style: site.plan.profile.style, kind: '', variant: 0, surfaces: site.surfaces };
      const grid = placementGridFor(site);
      const ordered = grid ? grid.orderedCells(focus.x, focus.z) : [];
      const nearBandRadius = Math.max(settings.nearOut ?? 84, settings.smallRange ?? 95) + (grid?.cellSize ?? 48) * 1.5;
      const nearBandSq = nearBandRadius * nearBandRadius;
      for (const cell of ordered) {
        if (!siteFullPass && cell.distSq > nearBandSq && !cell.hasTimedFade) {
          PerfCounters.inc('settlementFarCellsSkipped');
          continue;
        }
        let cellHasTimedFade = false;
        const indices = cell.indices;
        for (let ci = 0; ci < indices.length; ci += 1) {
          const index = indices[ci];
          const placement = placements[index];
          const id = placement.objectId ??= `${site.id}:${index}`, distance = Math.hypot(placement.x - focus.x, placement.z - focus.z);
          const district = districtCoverage || site.districtTargets?.size ? placementDistrictKey(site, placement) : null;
          const proxy = district !== null && site.districtTargets?.has(district);
          const range = proxy ? 0 : placement.small ? settings.smallRange : settings.farRange;
          let localCoverage = null;
          if (districtCoverage && index < site.plan.buildings.length) {
            if (!districtCoverage.has(district)) districtCoverage.set(district, { camera, complete: Boolean(site.placements) && !proxy, required: new Map() });
            localCoverage = districtCoverage.get(district);
          }
          const inView = !view.culls || view.inView(placement);
          const needsCoverage = index < site.plan.buildings.length && distance < range && inView;
          let entry = null;
          if ((!proxy && distance <= range + 20) || placement.shown > 0) {
            source.kind = placement.kind; source.variant = placement.variant;
            source.architecture = placement.architecture;
            const predicted = frame.townPredict ? approachDistance(placement, focus, ahead, distance) : distance;
            const priority = demandPriority(distance, predicted, inView, settings.nearOut, lead);
            entry = view.pool.request(placement.key, source, priority, settlementKeyCount(site, placement.key),
              predicted <= settings.nearOut + frame.town.approachMargin + lead, pass);
          }
          if (entry?.state === 'ready') {
            // Each band fades on the GPU's clock from when its target last changed
            // (timedFade.js), so a pass spanning many frames cannot skip a fade.
            const seconds = settings.fadeSeconds, inRange = distance < range;
            if (!entry.near && placement.nearClock?.target) placement.nearClock = null;
            const prevWantsNear = placement.wantsNear;
            const wantNear = !entry.far || (Boolean(entry.near) && distance < (placement.wantsNear ? settings.nearOut : settings.nearIn));
            placement.wantsNear = wantNear;
            const prevNearTarget = placement.nearClock?.target ?? 0;
            const prevFarTarget = placement.farClock?.target ?? 0;
            const nextNearTarget = inRange && wantNear ? 1 : 0;
            const nextFarTarget = entry.far && inRange && !wantNear ? 1 : 0;
            if (prevWantsNear !== undefined && prevWantsNear !== wantNear && inRange) {
              PerfCounters.inc('settlementLodSwitches');
            }
            const nearClock = placement.nearClock = retargetFade(placement.nearClock, nextNearTarget, timestamp, seconds);
            const farClock = placement.farClock = entry.far ? retargetFade(placement.farClock, nextFarTarget, timestamp, seconds) : null;
            const nearValue = fadeValue(nearClock, timestamp, seconds);
            const farValue = farClock ? fadeValue(farClock, timestamp, seconds) : 0;
            if (prevNearTarget !== nextNearTarget && nearValue === nextNearTarget) {
              PerfCounters.inc('settlementFadeSnaps');
            }
            if (farClock && prevFarTarget !== nextFarTarget && farValue === nextFarTarget) {
              PerfCounters.inc('settlementFadeSnaps');
            }
            if (nearValue !== nearClock.target) {
              const endsAt = fadeEndsAt(nearClock, seconds);
              fading = true;
              settlesAt = Math.max(settlesAt, endsAt);
              cellHasTimedFade = true;
            }
            if (farClock && farValue !== farClock.target) {
              const endsAt = fadeEndsAt(farClock, seconds);
              fading = true;
              settlesAt = Math.max(settlesAt, endsAt);
              cellHasTimedFade = true;
            }
            placement.shown = Math.min(1, nearValue + farValue);
            let rows = view.rows.get(placement.key);
            if (!rows) {
              rows = { entry, storage: new InstanceLodRows(['near', 'far']), anchor: new InstanceAnchor(), published: {}, tiers: new Map(),
                seenAt: new Map() };
              view.rows.set(placement.key, rows);
            }
            rows.entry = entry;
            rows.seenAt.set(id, pass);
            const nearLive = inView && (nearClock.target === 1 || nearValue > 0);
            const farLive = inView && Boolean(farClock) && (farClock.target === 1 || farValue > 0);
            const nearFade = nearLive ? encodeFade(nearClock, timestamp, seconds) : 0;
            const farFade = farLive ? encodeFade(farClock, timestamp, seconds) : 0;
            if (nearFade >= 2 || farFade >= 2) cellHasTimedFade = true;
            const drawn = nearFade > 0 || farFade > 0;
            if (drawn) {
              if (needsCoverage) for (const target of [coverage, localCoverage]) {
                if (!target) continue;
                if (!target.required.has(placement.key)) target.required.set(placement.key, new Set());
                if (nearFade > 0) target.required.get(placement.key).add('near');
                if (farFade > 0) target.required.get(placement.key).add('far');
              }
              shown++; if (index < site.plan.buildings.length) buildings++; else props++;
            }
            // Every ready key is still published each pass (its anchor follows the origin there),
            // but a placement whose rows would compare equal sends no change and allocates nothing.
            if (!pending.has(placement.key)) pending.set(placement.key, new Map());
            const sent = placement.sent ??= { rows: null, near: 0, far: 0, nearMatrix: null, farMatrix: null };
            if (sent.rows !== rows || sent.near !== nearFade || sent.far !== farFade
                || sent.nearMatrix !== placement.near?.matrix || sent.farMatrix !== placement.far?.matrix) {
              const representations = [];
              if (nearFade > 0) representations.push({ ...placement.near, band: 'near', fade: nearFade, objectId: id,
                quantizedFade: Math.fround(nearFade), ditherDirection: 1 });
              if (farFade > 0) representations.push({ ...placement.far, band: 'far', fade: farFade, objectId: id,
                quantizedFade: Math.fround(farFade), ditherDirection: -1 });
              pending.get(placement.key).set(id, representations);
              if (!pendingSents.has(placement.key)) pendingSents.set(placement.key, new Set());
              pendingSents.get(placement.key).add(sent);
              sent.rows = rows; sent.near = nearFade; sent.far = farFade;
              sent.nearMatrix = placement.near?.matrix; sent.farMatrix = placement.far?.matrix;
            }
          } else if (placement.sent) placement.sent.rows = null;
          if (needsCoverage && (entry?.state !== 'ready' || placement.shown < 1)) {
            if (coverage) coverage.complete = false;
            if (localCoverage) localCoverage.complete = false;
          }
          PerfCounters.inc('settlementPlacementsEvaluated');
          if (++units % SLICE === 0) { yield* flush(); yield; }
        }
        cell.hasTimedFade = cellHasTimedFade;
      }
      yield* flush();
      if (siteFullPass) {
        if (publicationFailed) {
          coverage.complete = false;
          for (const district of districtCoverage?.values() ?? []) district.complete = false;
        }
        site.buildingCoverage = coverage;
        site.districtCoverage = districtCoverage;
        site.lastFullFocus = { x: focus.x, z: focus.z };
      }
    }
    yield* flush();
    // Eviction and culled/unready placements retire locally on full passes; partial near-cell passes
    // intentionally leave settled far cells untouched.
    if (allFullPass) {
      for (const [key, rows] of view.rows) {
        if (rows.entry.state !== 'ready') { view.rows.delete(key); continue; }
        const inspected = new Set(), remove = new Map();
        for (const band of ['near', 'far']) for (const id of rows.storage.indices[band].keys()) {
          if (!inspected.has(id)) {
            inspected.add(id);
            if (rows.seenAt.get(id) !== pass) { remove.set(id, []); rows.seenAt.delete(id); }
          }
          // Scan retained IDs under the same budget, even when none need removal.
          PerfCounters.inc('settlementRetirementRowsChecked');
          if (++units % SLICE === 0) {
            if (remove.size) { if (!(yield* publishSettlementRows(view, key, remove, budget))) view.dirty = true; remove.clear(); }
            yield;
          }
        }
        if (remove.size) { if (!(yield* publishSettlementRows(view, key, remove, budget))) view.dirty = true; yield; }
      }
      view.visibleBuildings = buildings; view.visibleProps = props;
      PerfCounters.set('settlementInstances', shown);
    }
    view.fadeSettlesAt = settlesAt;
    return fading;
  } finally {
    // A cancelled pass must resend classified but uncommitted placements.
    for (const sents of pendingSents.values()) for (const sent of sents) sent.rows = null;
  }
}

/** Rebase roots at mesh granularity; their retained instance rows stay untouched. */
export function placeSettlementRows(view) {
  const origin = view.origin, retirement = view.pool.retirementVersion ?? 0;
  const state = view.rowPlacementState ??= { x: NaN, z: NaN, retirement: -1 };
  const moved = state.x !== origin.x || state.z !== origin.z;
  const retired = state.retirement !== retirement;
  if (!moved && !retired) return;
  for (const rows of view.rows.values()) for (const [tier, anchor] of rows.tiers) {
    PerfCounters.inc('settlementPlacementTiersVisited');
    if (retired && tier.meshes.every(mesh => !mesh.parent)) { rows.tiers.delete(tier); continue; }
    if (moved) for (const mesh of tier.meshes) anchor.place(mesh, origin);
  }
  state.x = origin.x; state.z = origin.z; state.retirement = retirement;
}
