import { WorldMapToolbar } from './WorldMapToolbar.js';
import { WorldMapVectorScene } from './WorldMapVectorScene.js';
import { getWorldVectorModel } from './worldMapModelCache.js';
import { HOVER_RADIUS_PX, nearestRecord, playerOnMap } from './worldMapRecords.js';
import {
  DEFAULT_WORLD_MAP_PRESET,
  WORLD_MAP_PRESETS,
  createVectorView,
  findVectorMapCell,
  getVectorCellDetails,
  panVectorView,
  presetLayerDefaults,
  resizeVectorView,
  screenToVectorSource,
  vectorViewBox,
  zoomVectorView,
} from './worldMapVector.js';

/**
 * The detailed map, drawn as SVG from an import's cartography. It and
 * `AtlasWorldMap` answer the same calls, so the overlay can show either.
 */
export class VectorWorldMap {
  constructor({ element, toolbar, signal, controller, getViewportSize }) {
    this.element = element;
    this.controller = controller;
    this.getViewportSize = getViewportSize;
    this.hint = 'Click to travel · drag to pan · scroll to zoom · hover for details · Esc to close';
    this.toolbar = new WorldMapToolbar({
      element: toolbar,
      signal,
      onPreset: (preset) => this.setPreset(preset),
      onLayer: (id, shown) => this.setLayer(id, shown),
      onZoom: (factor) => this.zoomAtCenter(factor),
      onFit: () => this.fit(),
    });
    this.clear();
  }

  get ready() {
    return Boolean(this.view);
  }

  clear() {
    this.model = null;
    this.scene = null;
    this.view = null;
    this.element.replaceChildren();
    this.choosePreset(DEFAULT_WORLD_MAP_PRESET);
  }

  /** Throws when the campaign's cartography cannot be decoded. */
  load(campaign, baseTerrain) {
    this.model = getWorldVectorModel(campaign, baseTerrain);
  }

  setVisible(visible) {
    this.element.toggleAttribute('hidden', !visible);
    this.toolbar.show(visible);
  }

  refresh() {
    this.view ??= this.fittedView();
    if (!this.scene) {
      this.scene = new WorldMapVectorScene(this.element, this.model, this.controller.getCampaignData());
      this.scene.showPreset(this.preset);
    }
    this.scene.placePlayer(playerOnMap(this.controller));
    this.applyView();
  }

  fittedView() {
    const { width, height } = this.getViewportSize();
    return createVectorView({
      sourceWidth: this.model.width,
      sourceHeight: this.model.height,
      viewportWidth: width,
      viewportHeight: height,
    });
  }

  fit() {
    if (!this.model) return;
    this.view = this.fittedView();
    this.applyView();
  }

  choosePreset(preset) {
    this.preset = preset;
    this.layers = presetLayerDefaults(preset);
    this.toolbar.showChoices(preset, this.layers);
  }

  setPreset(preset) {
    if (!WORLD_MAP_PRESETS.some(({ id }) => id === preset)) return;
    this.choosePreset(preset);
    this.scene?.showPreset(preset);
    this.applyView();
  }

  setLayer(id, shown) {
    this.layers[id] = shown;
    this.applyView();
  }

  applyView() {
    if (!this.view || !this.scene) return;
    const box = vectorViewBox(this.view);
    this.element.setAttribute('viewBox', `${box.x} ${box.y} ${box.width} ${box.height}`);
    this.toolbar.showZoom(this.view.zoom);
    this.scene.scaleSymbols(box.width / this.view.viewportWidth);
    this.scene.showLayers(this.layers, this.view.zoom);
  }

  resize() {
    if (!this.view) return;
    const { width, height } = this.getViewportSize();
    this.view = resizeVectorView(this.view, width, height);
    this.applyView();
  }

  zoomAtCenter(factor) {
    if (!this.view) return;
    this.zoomAt({ x: this.view.viewportWidth / 2, y: this.view.viewportHeight / 2 }, factor);
  }

  zoomAt({ x, y }, factor) {
    this.view = zoomVectorView(this.view, factor, x, y);
    this.applyView();
  }

  pan(deltaX, deltaY) {
    this.view = panVectorView(this.view, deltaX, deltaY);
    this.applyView();
  }

  /** The share of the map under a screen point; past an edge it runs outside 0–1. */
  positionAt({ x, y }) {
    const source = screenToVectorSource(this.view, x, y);
    return { nx: source.x / this.model.width, nz: source.y / this.model.height };
  }

  /** What lies under a screen point, for the tooltip, or null off the map. */
  describeAt({ x, y }) {
    const source = screenToVectorSource(this.view, x, y);
    const cellIndex = findVectorMapCell(this.model, source.x, source.y);
    if (cellIndex < 0) return null;
    const campaign = this.controller.getCampaignData();
    const details = getVectorCellDetails(
      this.model,
      cellIndex,
      campaign,
      this.controller.getBaseTerrain(),
    );
    const burg = details.burgId
      ? campaign.burgs?.findLast(({ i }) => Number(i) === details.burgId)
      : this.recordNear(campaign.burgs, source);
    const marker = this.layers.markers ? this.recordNear(campaign.markers, source) : null;
    return [
      burg?.name,
      marker && `${marker.icon || 'Marker'} ${marker.type ?? ''}`.trim(),
      details.biome,
      `Height ${details.height}`,
      details.state,
      details.province,
      details.culture,
      details.religion,
    ].filter(Boolean).join(' · ');
  }

  recordNear(records, source) {
    const unitsPerPixel = vectorViewBox(this.view).width / this.view.viewportWidth;
    return nearestRecord(
      records?.filter(({ removed }) => !removed),
      HOVER_RADIUS_PX * unitsPerPixel,
      ({ x, y }) => Math.hypot(Number(x) - source.x, Number(y) - source.y),
    );
  }
}
