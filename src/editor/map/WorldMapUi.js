import { AtlasWorldMap } from './AtlasWorldMap.js';
import { VectorWorldMap } from './VectorWorldMap.js';
import { WorldMapPointer } from './WorldMapPointer.js';
import { normalizedToCanonicalWorld } from './worldMapCoordinates.js';
import { worldMapMarkup } from './worldMapMarkup.js';
import { clamp } from './worldMapRecords.js';

const DAMAGED_NOTICE = 'Detailed map data is damaged. Showing the legacy map instead; re-import the Azgaar Full JSON to repair it.';
const LEGACY_NOTICE = 'Legacy map preview. Re-import the Azgaar Full JSON once to unlock crisp vector zoom and map views.';
/** The tooltip hangs this far below and right of the pointer. */
const TOOLTIP_OFFSET_PX = 14;
/** Room the tooltip needs before the window's right and bottom edges. */
const TOOLTIP_ROOM = Object.freeze({ width: 340, height: 52 });
const TOOLTIP_MIN_PX = 8;

/**
 * The full-screen world map. It picks which of the two maps a world can show —
 * the vector map, or the coarse atlas without usable cartography — and turns
 * pointer gestures on it into panning, zooming, tooltips and travel.
 */
export class WorldMapUi {
  constructor({ root, controller }) {
    this.controller = controller;
    this.overlay = document.createElement('div');
    this.overlay.className = 'world-map-overlay';
    this.overlay.hidden = true;
    this.overlay.innerHTML = worldMapMarkup();
    root.append(this.overlay);

    const byRole = (role) => this.overlay.querySelector(`[data-role="world-map-${role}"]`);
    this.body = byRole('body');
    this.emptyState = byRole('empty');
    this.legacyNotice = byRole('legacy-notice');
    this.tooltip = byRole('tooltip');
    this.hint = byRole('hint');

    this.listening = new AbortController();
    const { signal } = this.listening;
    const getViewportSize = () => this.getViewportSize();
    this.vectorMap = new VectorWorldMap({
      element: byRole('vector'), toolbar: byRole('toolbar'), signal, controller, getViewportSize,
    });
    this.atlasMap = new AtlasWorldMap({ element: byRole('canvas'), controller, getViewportSize });
    /** The map this world can show, chosen when it is first opened. */
    this.map = null;
    this.campaign = null;
    this.wasOpen = false;

    this.pointer = new WorldMapPointer({
      surfaces: [this.vectorMap.element, this.atlasMap.element],
      signal,
      canPress: () => Boolean(this.map?.ready),
      onZoom: (event, factor) => this.zoom(event, factor),
      onDrag: (deltaX, deltaY) => this.map.pan(deltaX, deltaY),
      onClick: (event) => this.travelTo(event),
      onHover: (event) => this.updateTooltip(event),
      onHoverEnd: () => this.hideTooltip(),
    });
    byRole('close').addEventListener('click', () => controller.close(), { signal });
    this.overlay.addEventListener('click', (event) => {
      if (event.target === this.overlay) controller.close();
    }, { signal });

    this.resizeObserver = new ResizeObserver(() => {
      // Closing shrinks the window to nothing; fitting to that would lose the player's place.
      if (this.wasOpen) this.map?.resize();
    });
    this.resizeObserver.observe(this.body);
    this.unsubscribe = controller.subscribe((state) => this.render(state));
  }

  getViewportSize() {
    const { width, height } = this.body.getBoundingClientRect();
    return { width: Math.max(1, width), height: Math.max(1, height) };
  }

  render({ isOpen, available }) {
    const opening = isOpen && !this.wasOpen;
    this.wasOpen = isOpen;
    this.overlay.hidden = !isOpen;
    this.hideTooltip();
    if (!isOpen) {
      this.pointer.cancel();
      return;
    }

    this.emptyState.hidden = available;
    if (!available) {
      this.showMap(null);
      return;
    }
    this.chooseMap();
    this.showMap(this.map);
    this.map.refresh({ opening });
  }

  showMap(map) {
    this.vectorMap.setVisible(map === this.vectorMap);
    this.atlasMap.setVisible(map === this.atlasMap);
    this.legacyNotice.hidden = map !== this.atlasMap;
    if (map) this.hint.textContent = map.hint;
  }

  /** Load the campaign's map, unless it is the one already loaded. */
  chooseMap() {
    const campaign = this.controller.getCampaignData();
    if (campaign === this.campaign && this.map) return;
    this.campaign = campaign;
    this.pointer.cancel();
    this.vectorMap.clear();
    this.atlasMap.clear();
    const baseTerrain = this.controller.getBaseTerrain();
    if (campaign?.cartography && this.loadVectorMap(campaign, baseTerrain)) {
      this.map = this.vectorMap;
      return;
    }
    this.map = this.atlasMap;
    this.legacyNotice.textContent = campaign?.cartography ? DAMAGED_NOTICE : LEGACY_NOTICE;
    this.atlasMap.load(baseTerrain);
  }

  loadVectorMap(campaign, baseTerrain) {
    try {
      this.vectorMap.load(campaign, baseTerrain);
      return true;
    } catch (error) {
      console.warn('Unable to decode detailed Azgaar cartography; using raster fallback.', error);
      return false;
    }
  }

  /** The pointer's place on the map's own surface. */
  pointOnMap(event) {
    const { left, top } = this.map.element.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  }

  zoom(event, factor) {
    if (!this.map?.ready) return;
    this.map.zoomAt(this.pointOnMap(event), factor);
    this.hideTooltip();
  }

  travelTo(event) {
    const campaign = this.controller.getCampaignData();
    if (!campaign) return;
    const { nx, nz } = this.map.positionAt(this.pointOnMap(event));
    const world = normalizedToCanonicalWorld(
      clamp(nx, 0, 1),
      clamp(nz, 0, 1),
      campaign.source.target,
      this.controller.tileSize,
    );
    this.controller.teleportTo(world.x, world.z);
  }

  updateTooltip(event) {
    if (!this.map?.ready) return;
    const point = this.pointOnMap(event);
    const text = this.map.describeAt(point);
    if (text === null) this.hideTooltip();
    else this.showTooltip(text, point);
  }

  showTooltip(text, { x, y }) {
    const right = Math.max(TOOLTIP_MIN_PX, this.body.clientWidth - TOOLTIP_ROOM.width);
    const bottom = Math.max(TOOLTIP_MIN_PX, this.body.clientHeight - TOOLTIP_ROOM.height);
    this.tooltip.hidden = false;
    this.tooltip.textContent = text;
    this.tooltip.style.left = `${Math.min(x + TOOLTIP_OFFSET_PX, right)}px`;
    this.tooltip.style.top = `${Math.min(y + TOOLTIP_OFFSET_PX, bottom)}px`;
  }

  hideTooltip() {
    this.tooltip.hidden = true;
  }

  dispose() {
    this.unsubscribe?.();
    this.resizeObserver.disconnect();
    this.listening.abort();
    this.overlay.remove();
  }
}
