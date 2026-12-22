import { paintWorldMapAtlas } from './worldMapAtlas.js';
import { burgToNormalized } from './worldMapCoordinates.js';
import { HOVER_RADIUS_PX, clamp, hasPoint, nearestRecord, playerOnMap } from './worldMapRecords.js';

const MAX_ZOOM_FACTOR = 24;
/** How far past fitting the window the map is zoomed before ordinary burgs are named. */
const LABEL_ZOOM_FACTOR = 1.4;
/** Burgs this far outside the canvas are still drawn, for the part that shows. */
const BURG_MARGIN_PX = 20;
/** How much of the atlas's size the view may travel past its edge. */
const PAN_MARGIN = 0.5;
const BURG_STYLE = Object.freeze({
  radius: 3, ring: 'rgba(0, 0, 0, 0.55)', ringWidth: 1, font: '11px Inter, sans-serif',
});
const CAPITAL_STYLE = Object.freeze({
  radius: 5, ring: '#f7e9b0', ringWidth: 2, font: '600 12px Inter, sans-serif',
});

function drawDisc(context, { x, y }, { radius, fill, ring, ringWidth }) {
  context.beginPath();
  context.fillStyle = fill;
  context.strokeStyle = ring;
  context.lineWidth = ringWidth;
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
  context.stroke();
}

function drawBurgName(context, name, { x, y }, font) {
  context.font = font;
  context.textAlign = 'center';
  context.lineWidth = 3;
  context.strokeStyle = 'rgba(10, 14, 11, 0.85)';
  context.strokeText(name, x, y);
  context.fillStyle = 'rgba(237, 243, 238, 0.92)';
  context.fillText(name, x, y);
}

/**
 * The fallback map for worlds without usable cartography: the coarse macro
 * atlas scaled up on a canvas, with its burgs. It and `VectorWorldMap` answer
 * the same calls, so the overlay can show either.
 */
export class AtlasWorldMap {
  constructor({ element, controller, getViewportSize }) {
    this.element = element;
    this.context = element.getContext('2d', { alpha: false });
    this.controller = controller;
    this.getViewportSize = getViewportSize;
    this.hint = 'Click to travel · drag to pan · scroll to zoom · Esc to close';
    this.drawQueued = false;
    this.clear();
  }

  get ready() {
    return Boolean(this.view);
  }

  clear() {
    this.atlas = null;
    /** `x` and `y` are the atlas pixel at the canvas centre, `scale` screen pixels to one of them. */
    this.view = null;
  }

  load(baseTerrain) {
    this.atlas = baseTerrain ? paintWorldMapAtlas(baseTerrain) : null;
  }

  setVisible(visible) {
    this.element.hidden = !visible;
  }

  refresh({ opening }) {
    if (!this.view) this.fitToPlayer();
    if (opening) this.draw();
  }

  /** Size the canvas to the window, and return the scale at which the whole atlas fits it. */
  fitCanvas() {
    const { width, height } = this.windowPixels();
    this.element.width = width;
    this.element.height = height;
    return Math.min(width / this.atlas.width, height / this.atlas.height);
  }

  windowPixels() {
    const { width, height } = this.getViewportSize();
    return { width: Math.round(width), height: Math.round(height) };
  }

  fitToPlayer() {
    if (!this.atlas) return;
    const scale = this.fitCanvas();
    const { nx, nz } = playerOnMap(this.controller) ?? { nx: 0.5, nz: 0.5 };
    this.view = {
      scale,
      minScale: scale,
      x: clamp(nx, 0, 1) * this.atlas.width,
      y: clamp(nz, 0, 1) * this.atlas.height,
    };
    this.draw();
  }

  resize() {
    if (!this.view) return;
    const { width, height } = this.windowPixels();
    if (this.element.width === width && this.element.height === height) return;
    this.view.minScale = this.fitCanvas();
    this.view.scale = Math.max(this.view.scale, this.view.minScale);
    this.scheduleDraw();
  }

  zoomAt(point, factor) {
    const { view } = this;
    const before = this.toAtlas(point);
    view.scale = clamp(view.scale * factor, view.minScale, view.minScale * MAX_ZOOM_FACTOR);
    const after = this.toAtlas(point);
    this.moveView(before.x - after.x, before.y - after.y);
  }

  pan(deltaX, deltaY) {
    this.moveView(-deltaX / this.view.scale, -deltaY / this.view.scale);
  }

  moveView(deltaX, deltaY) {
    const { view, atlas: { width, height } } = this;
    view.x = clamp(view.x + deltaX, -width * PAN_MARGIN, width * (1 + PAN_MARGIN));
    view.y = clamp(view.y + deltaY, -height * PAN_MARGIN, height * (1 + PAN_MARGIN));
    this.scheduleDraw();
  }

  toAtlas({ x, y }) {
    const { width, height } = this.element;
    return {
      x: (x - width / 2) / this.view.scale + this.view.x,
      y: (y - height / 2) / this.view.scale + this.view.y,
    };
  }

  /** Where a share of the map falls on the canvas. */
  toScreen({ nx, nz }) {
    const { width, height } = this.element;
    return {
      x: (nx * this.atlas.width - this.view.x) * this.view.scale + width / 2,
      y: (nz * this.atlas.height - this.view.y) * this.view.scale + height / 2,
    };
  }

  /** The share of the map under a screen point; past an edge it runs outside 0–1. */
  positionAt(point) {
    const { x, y } = this.toAtlas(point);
    return { nx: x / this.atlas.width, nz: y / this.atlas.height };
  }

  /** The burg under a screen point, for the tooltip. */
  describeAt({ x, y }) {
    const campaign = this.controller.getCampaignData();
    const burg = nearestRecord(campaign?.burgs, HOVER_RADIUS_PX, (candidate) => {
      const screen = this.toScreen(burgToNormalized(candidate, campaign.source));
      return Math.hypot(screen.x - x, screen.y - y);
    });
    if (!burg) return null;
    const state = campaign.states?.findLast(({ i }) => i === burg.state);
    return `${burg.name}${burg.capital ? ' (capital)' : ''}${state?.name ? ` · ${state.name}` : ''}`;
  }

  scheduleDraw() {
    if (this.drawQueued) return;
    this.drawQueued = true;
    requestAnimationFrame(() => {
      this.drawQueued = false;
      this.draw();
    });
  }

  draw() {
    if (!this.atlas || !this.view) return;
    const { context, view, element: { width, height } } = this;
    context.fillStyle = '#0b0f0c';
    context.fillRect(0, 0, width, height);
    context.save();
    context.imageSmoothingEnabled = true;
    context.translate(width / 2 - view.x * view.scale, height / 2 - view.y * view.scale);
    context.scale(view.scale, view.scale);
    context.drawImage(this.atlas, 0, 0);
    context.restore();
    this.drawBurgs();
    this.drawPlayer();
  }

  drawBurgs() {
    const campaign = this.controller.getCampaignData();
    if (!campaign) return;
    const { context, element: { width, height } } = this;
    const stateById = new Map((campaign.states ?? []).map((state) => [state.i, state]));
    const nameAll = this.view.scale > this.view.minScale * LABEL_ZOOM_FACTOR;
    for (const burg of campaign.burgs ?? []) {
      if (!hasPoint(burg)) continue;
      const { x, y } = this.toScreen(burgToNormalized(burg, campaign.source));
      if (x < -BURG_MARGIN_PX || x > width + BURG_MARGIN_PX
          || y < -BURG_MARGIN_PX || y > height + BURG_MARGIN_PX) continue;
      const style = burg.capital ? CAPITAL_STYLE : BURG_STYLE;
      drawDisc(context, { x, y }, { ...style, fill: stateById.get(burg.state)?.color ?? '#e5c76b' });
      if (burg.capital || nameAll) {
        drawBurgName(context, burg.name, { x, y: y - style.radius - 4 }, style.font);
      }
    }
  }

  drawPlayer() {
    const position = playerOnMap(this.controller);
    if (!position) return;
    drawDisc(this.context, this.toScreen(position), {
      radius: 6, fill: '#f0cf68', ring: '#1b1b12', ringWidth: 2,
    });
  }
}
