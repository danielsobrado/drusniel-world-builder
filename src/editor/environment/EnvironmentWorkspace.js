import { Vector3 } from 'three';
import { randomId } from '../../randomId.js';
import biomeLooksSource from '../../../config/biome-looks.yaml?compiled';
import { boundaryWeight, isBiomeId, LOOK_CHANNELS, MAX_VERTICES, validateBoundary, validateEnvironmentLooks } from './EnvironmentLooks.js';
import { EnvironmentGraphPanel } from './EnvironmentGraphPanel.js';
import { worldToCell } from '../world/WorldCoordinates.js';
import './EnvironmentWorkspace.css';

export const ENVIRONMENT_TOOLS = Object.freeze({
  pick: ['Pick', 'select'],
  draw: ['Draw Area', 'draw'],
  reshape: ['Reshape', 'anchors'],
  mask: ['Inspect Mask', 'eye'],
});
const channelLabels = { soil: 'Soil', canopy: 'Canopy', understory: 'Understory', rock: 'Rock', water: 'Water' };
const labelOf = (editor, id) => editor.tileCatalog.find(tile => tile.id === id)?.label ?? `Biome ${id}`;
const project = new Vector3();
const fallbackPalette = { soil: '#847665', canopy: '#67784a', understory: '#636c43', rock: '#91877c', water: '#ffffff' };

export class EnvironmentWorkspace {
  constructor(workspace) {
    this.workspace = workspace;
    this.editor = workspace.editor;
    this.controller = this.editor.controller;
    this.terrain = this.controller.terrainView;
    this.abort = new AbortController();
    this.mode = 'pick';
    this.page = 'palette';
    this.listMode = 'biomes';
    this.biome = 4;
    this.scope = 'biome';
    this.scene = document.createElement('section');
    this.scene.className = 'environment-browser';
    this.scene.innerHTML = `
      <h2 class="workspace-panel-heading">Environment browser</h2>
      <div class="environment-tabs" role="group" aria-label="Environment browser">
        <button type="button" data-list="biomes">Biomes</button><button type="button" data-list="areas">Areas</button>
      </div>
      <input type="search" placeholder="Filter…" aria-label="Filter biomes and areas">
      <div class="environment-results"></div>`;
    workspace.outliner.host.after(this.scene);
    this.properties = document.createElement('section');
    this.properties.className = 'environment-inspector';
    this.properties.innerHTML = `
      <header class="environment-selection"><strong></strong><select aria-label="Edit scope"></select></header>
      <p class="environment-preview-note" ${this.controller.environmentLookRenderer.canPreview ? 'hidden' : ''}>Live appearance requires WebGPU. Edits are saved with the world.</p>
      <div class="environment-tabs" role="group" aria-label="Environment properties">
        <button type="button" data-page="palette">Palette</button>
        <button type="button" data-page="surface">Surface</button>
        <button type="button" data-page="boundary">Boundary</button>
      </div>
      <div class="environment-page"></div>
      <p class="environment-message" role="status"></p>`;
    workspace.inspector.append(this.properties);
    this.tool = document.createElement('div');
    this.tool.className = 'environment-tool';
    this.tool.innerHTML = `<strong></strong><p></p><div class="environment-actions"><button type="button" data-area="finish">Finish outline</button>
      <button type="button" data-area="cancel">Cancel</button></div>`;
    workspace.sidebar.append(this.tool);
    this.overlay = document.createElement('canvas');
    this.overlay.className = 'environment-overlay';
    this.overlay.setAttribute('aria-hidden', 'true');
    this.context = this.overlay.getContext('2d');
    this.editor.viewport.append(this.overlay);
    this.graph = new EnvironmentGraphPanel(workspace.shell, {
      config: this.terrain.stylizedConfig,
      renderer: this.terrain.renderer,
      canPreviewWorld: () => this.controller.environmentLookRenderer.canPreview,
      preview: (target, graph) => this.preview(this.withGraph(target, graph)),
      restore: () => this.clearPreview(),
      apply: (target, graph) => this.run(() => {
        this.commit(this.withGraph(target, graph));
        this.closeGraph(false);
        this.properties.querySelector(`[data-graph-target="${target}"]`)?.focus();
      }),
      cancel: () => this.closeGraph(),
    });
    const { signal } = this.abort;
    this.scene.addEventListener('click', event => this.onBrowserClick(event), { signal });
    this.scene.querySelector('input').addEventListener('input', () => this.renderBrowser(), { signal });
    this.properties.addEventListener('click', event => this.onPropertiesClick(event), { signal });
    this.properties.addEventListener('input', event => this.onPropertiesInput(event), { signal });
    this.properties.addEventListener('change', event => this.onPropertiesChange(event), { signal });
    this.properties.addEventListener('focusout', ({ target }) => {
      if (target.dataset.swatch && this.hasPreview) this.clearPreview();
    }, { signal });
    this.tool.addEventListener('click', ({ target }) => {
      if (target.dataset.area === 'finish') this.run(() => this.finishArea());
      if (target.dataset.area === 'cancel') this.cancelDrawing();
    }, { signal });
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) {
      this.controller.canvas.addEventListener(type, event => this.onPointer(event), { capture: true, signal });
    }
    this.controller.onEnvironmentLooksChanged = () => {
      this.hasPreview = false;
      this.cacheOutline = null;
      this.render();
    };
    this.unsubscribeMap = this.controller.subscribeMap(() => {
      if (this.active && this.catalog !== this.editor.tileCatalog) this.render();
    });
  }

  get active() {
    const { shell } = this.workspace;
    return shell.hasAttribute('data-docked') && shell.dataset.workspace === 'environment';
  }

  get document() { return this.controller.environmentLooks; }
  get area() { return this.document.areas.find(({ id }) => id === this.areaId); }
  get look() { return this.scope === 'area' ? this.area : this.document.biomes[this.biome]; }
  get label() { return this.scope === 'area' && this.area ? this.area.name : labelOf(this.editor, this.biome); }

  setActive(active) {
    this.scene.hidden = this.properties.hidden = this.tool.hidden = this.overlay.hidden = !active;
    if (active) this.render();
    else {
      this.closeGraph(false);
      this.clearPreview();
      this.cancelDrawing();
    }
  }

  setMode(mode) {
    if (this.mode === mode) return;
    this.cancelDrawing();
    this.mode = mode;
    if (mode !== 'pick') this.showPage('boundary');
    this.renderTool();
  }

  escape() {
    if (!this.graph.element.hidden) { this.closeGraph(); return true; }
    if (this.drawing || this.drag) { this.cancelDrawing(); return true; }
    return false;
  }

  closeGraph(restoreFocus = true) {
    if (this.graph.element.hidden) return;
    const target = this.graph.target;
    this.graph.close();
    this.clearPreview();
    if (restoreFocus && this.active) this.properties.querySelector(`[data-graph-target="${target}"]`)?.focus();
  }

  cancelDrawing() {
    this.drawing = this.drag = null;
    this.renderTool();
  }

  showPage(page) {
    this.page = page;
    this.renderProperties();
  }

  changeTarget(biome, areaId = null, scope = 'biome') {
    this.closeGraph(false);
    this.clearPreview();
    this.biome = biome;
    this.areaId = areaId;
    this.scope = scope;
    this.listMode = scope === 'area' ? 'areas' : 'biomes';
    this.render();
    if (this.workspace.compact) this.workspace.showCompactPanel('inspector');
  }

  onBrowserClick(event) {
    const button = event.target.closest('button');
    if (button?.dataset.list) {
      this.listMode = button.dataset.list;
      this.renderBrowser();
      return;
    }
    if (button?.dataset.biome) this.changeTarget(Number(button.dataset.biome));
    const area = this.document.areas.find(({ id }) => id === button?.dataset.areaId);
    if (area) {
      const point = area.points[0];
      const cell = worldToCell(point.x, point.z, this.editor.tileMap.tileSize);
      const biome = this.editor.tileMap.get(cell.x, cell.z);
      this.changeTarget(isBiomeId(biome) ? biome : this.biome, area.id, 'area');
    }
  }

  onPropertiesClick(event) {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.page) {
      this.closeGraph(false);
      this.showPage(button.dataset.page);
      this.properties.querySelector(`[data-page="${this.page}"]`).focus();
    }
    if (button.dataset.graphTarget) this.run(() => {
      this.openGraph(button.dataset.graphTarget);
    });
    if (button.dataset.resetSwatch) this.run(() => this.commit(this.withSwatch(button.dataset.resetSwatch)));
    if (button.dataset.order && this.area) this.run(() => {
      const next = this.draft();
      const index = next.areas.findIndex(({ id }) => id === this.areaId);
      const swap = index + Number(button.dataset.order);
      if (swap < 0 || swap >= next.areas.length) return;
      [next.areas[index], next.areas[swap]] = [next.areas[swap], next.areas[index]];
      this.commit(next);
    });
    if (button.dataset.deleteArea !== undefined && this.area) this.run(() => {
      const next = this.draft();
      next.areas = next.areas.filter(({ id }) => id !== this.areaId);
      this.commit(next);
    });
    if (button.dataset.focusArea !== undefined && this.area) {
      const p = this.area.points[0];
      const { x, z } = worldToCell(p.x, p.z, this.editor.tileMap.tileSize);
      this.controller.focusCell(x, z);
      if (this.workspace.compact) this.workspace.showCompactPanel(null);
    }
  }

  openGraph(target, options) {
    this.closeGraph(false);
    this.showPage('surface');
    void this.graph.open(target, this.look?.graphs?.[target], this.label, options);
  }

  onPropertiesInput({ target }) {
    if (target.dataset.swatch) this.run(() => this.preview(this.withSwatch(target.dataset.swatch, target.value)));
  }

  onPropertiesChange({ target }) {
    this.run(() => {
      if (target.matches('select[aria-label="Edit scope"]')) this.changeTarget(this.biome, this.areaId, target.value);
      if (target.dataset.swatch) this.commit(this.withSwatch(target.dataset.swatch, target.value));
      if (target.dataset.boundary) {
        const next = this.draft();
        const key = target.dataset.boundary;
        this.editLook(next)[key] = key === 'name' ? target.value.trim() : target.valueAsNumber;
        this.commit(next);
      }
    });
  }

  draft() { return structuredClone(this.document); }

  editLook(document) {
    if (this.scope === 'area') return document.areas.find(({ id }) => id === this.areaId);
    return document.biomes[this.biome] ??= {};
  }

  withSwatch(channel, value) {
    const document = this.draft();
    const look = this.editLook(document);
    look.palette ??= {};
    if (value) look.palette[channel] = value;
    else delete look.palette[channel];
    return this.pruneBiome(document, look);
  }

  withGraph(target, graph) {
    const document = this.draft();
    const look = this.editLook(document);
    look.graphs ??= {};
    if (graph.nodes.length) look.graphs[target] = graph;
    else delete look.graphs[target];
    return this.pruneBiome(document, look);
  }

  pruneBiome(document, look) {
    if (this.scope === 'biome' && !Object.keys(look.palette ?? {}).length && !Object.keys(look.graphs ?? {}).length) {
      delete document.biomes[this.biome];
    }
    return document;
  }

  preview(document) {
    const validated = validateEnvironmentLooks(document, this.editor.tileMap.tileSize);
    if (!this.controller.environmentLookRenderer.canPreview) return false;
    this.controller.environmentLookRenderer.setDocument(validated);
    this.hasPreview = true;
    this.message('');
    return true;
  }

  clearPreview() {
    if (!this.hasPreview) return;
    this.controller.environmentLookRenderer.setDocument(this.document);
    this.hasPreview = false;
  }

  commit(document) {
    this.controller.commitEnvironmentLooks(document);
    this.hasPreview = false;
    this.message('');
  }

  message(text) { this.properties.querySelector('[role="status"]').textContent = text; }
  run(action) { try { action(); } catch (error) { this.message(error.message); } }

  onPointer(event) {
    if (!this.active || this.controller.isWorldInputBlocked() || this.controller.spacePressed
      || this.controller.tool !== 'select'
      || (event.type === 'pointerdown' && event.button !== 0)) return;
    if (event.type === 'pointerdown' || this.drag) event.stopImmediatePropagation();
    if (event.type === 'pointercancel' || event.type === 'lostpointercapture') {
      if (this.drag?.pointerId === event.pointerId) this.cancelDrawing();
      return;
    }
    if (event.type === 'pointerup' && this.drag?.pointerId === event.pointerId) {
      const { points } = this.drag;
      this.drag = null;
      this.run(() => {
        const next = this.draft();
        this.editLook(next).points = points;
        this.commit(next);
      });
      return;
    }
    if (event.type !== 'pointerdown' && !(event.type === 'pointermove' && this.drag?.pointerId === event.pointerId)) return;
    const point = this.controller.pickCanonicalConstructionPoint(event);
    if (!point) return;
    if (this.drag) {
      this.drag.points[this.drag.index] = point;
      this.cacheOutline = null;
      return;
    }
    this.run(() => {
      if (this.mode === 'draw') {
        this.drawing ??= [];
        if (this.drawing.length === MAX_VERTICES) throw new Error(`Finish the outline after ${MAX_VERTICES} points.`);
        this.drawing.push(point);
        this.cacheOutline = null;
        this.renderTool();
      } else if (this.mode === 'reshape') this.startReshape(event);
      else this.pick(point);
    });
  }

  pick(point) {
    const cell = worldToCell(point.x, point.z, this.editor.tileMap.tileSize);
    const biome = this.editor.tileMap.get(cell.x, cell.z);
    const area = this.document.areas.findLast(({ points }) => boundaryWeight(points, 0, point.x, point.z) > 0);
    if (isBiomeId(biome) || area) this.changeTarget(isBiomeId(biome) ? biome : this.biome, area?.id, area ? 'area' : 'biome');
  }

  finishArea() {
    const points = this.drawing ?? [];
    validateBoundary(points, this.editor.tileMap.tileSize);
    const next = this.draft();
    const id = randomId();
    const cell = worldToCell(points[0].x, points[0].z, this.editor.tileMap.tileSize);
    const biome = this.editor.tileMap.get(cell.x, cell.z);
    let number = next.areas.length + 1;
    while (next.areas.some(({ name }) => name === `Area ${number}`)) number += 1;
    next.areas.push({ id, name: `Area ${number}`, points, feather: 8 });
    this.commit(next);
    this.drawing = null;
    this.mode = 'reshape';
    this.changeTarget(isBiomeId(biome) ? biome : this.biome, id, 'area');
    this.workspace.queueRender();
    this.properties.querySelector('[data-boundary="name"]')?.select();
  }

  startReshape(event) {
    if (!this.area || this.scope !== 'area') return;
    const rect = this.overlay.getBoundingClientRect();
    const index = this.area.points.findIndex(point => {
      const projected = this.projectPoint(point, rect.width, rect.height);
      return projected.visible && Math.hypot(projected.x + rect.left - event.clientX, projected.y + rect.top - event.clientY) < 13;
    });
    if (index < 0) return;
    this.drag = { index, pointerId: event.pointerId, points: structuredClone(this.area.points) };
    this.controller.canvas.setPointerCapture(event.pointerId);
  }

  render() {
    if (!this.active) return;
    const selectedGraph = this.graph.element.hidden ? null : this.graph.target;
    if (this.scope === 'area' && !this.area) {
      this.scope = 'biome';
      this.closeGraph(false);
    } else if (selectedGraph && !this.hasPreview) this.closeGraph(false);
    this.catalog = this.editor.tileCatalog;
    this.renderBrowser();
    this.renderProperties();
    this.renderTool();
  }

  renderTool() {
    const [label] = ENVIRONMENT_TOOLS[this.mode];
    this.tool.querySelector('strong').textContent = label;
    this.tool.querySelector('p').textContent = {
      pick: 'Click terrain to choose its biome or area.',
      draw: 'Click at least three points on the ground, then finish the outline.',
      reshape: 'Drag a boundary point in the viewport.',
      mask: 'Inspect the selected area’s boundary and feathering.',
    }[this.mode];
    this.tool.querySelector('.environment-actions').hidden = this.mode !== 'draw';
    this.tool.querySelector('[data-area="finish"]').disabled = (this.drawing?.length ?? 0) < 3;
  }

  renderBrowser() {
    const query = this.scene.querySelector('input').value.trim().toLowerCase();
    for (const button of this.scene.querySelectorAll('[data-list]')) button.setAttribute('aria-pressed', String(button.dataset.list === this.listMode));
    const items = this.listMode === 'biomes'
      ? this.editor.tileCatalog.filter(({ id }) => isBiomeId(id)).map(({ id, label, color }) => ({ id, label, color }))
      : this.document.areas.toReversed().map(({ id, name }) => ({ id, label: name }));
    const results = this.scene.querySelector('.environment-results');
    results.replaceChildren();
    items.filter(({ label }) => label.toLowerCase().includes(query)).forEach(({ id, label, color }) => {
      const button = document.createElement('button');
      const isArea = this.listMode === 'areas';
      button.type = 'button';
      button.dataset[isArea ? 'areaId' : 'biome'] = id;
      button.textContent = label;
      if (color) {
        const swatch = document.createElement('span');
        swatch.className = 'environment-swatch';
        swatch.style.backgroundColor = color;
        button.prepend(swatch);
      }
      button.setAttribute('aria-pressed', String(isArea ? this.scope === 'area' && id === this.areaId : this.scope === 'biome' && id === this.biome));
      results.append(button);
    });
    if (!results.childElementCount) results.textContent = query ? 'No matches.' : 'Draw an area to add it here.';
  }

  inheritedColor(channel) {
    if (this.scope === 'area' && this.document.biomes[this.biome]?.palette?.[channel]) return this.document.biomes[this.biome].palette[channel];
    const looks = this.editor.config.stylizedSurface.biomeLooks;
    if (channel === 'soil') return looks?.soil[this.biome] ?? this.editor.tileCatalog.find(({ id }) => id === this.biome)?.color ?? fallbackPalette.soil;
    if (channel === 'canopy') return looks?.canopy[this.biome] ?? fallbackPalette.canopy;
    return biomeLooksSource.biomeLooks.byTileId?.[this.biome]?.[channel]?.tint ?? fallbackPalette[channel];
  }

  renderProperties() {
    this.properties.querySelector('strong').textContent = `Environment / ${this.label}`;
    const select = this.properties.querySelector('select');
    select.replaceChildren(new Option(`Biome · ${labelOf(this.editor, this.biome)} (whole world)`, 'biome'));
    if (this.area) select.add(new Option(`Area · ${this.area.name}`, 'area'));
    select.value = this.scope;
    for (const button of this.properties.querySelectorAll('[data-page]')) button.setAttribute('aria-pressed', String(button.dataset.page === this.page));
    const page = this.properties.querySelector('.environment-page');
    if (this.page === 'palette') {
      page.innerHTML = LOOK_CHANNELS.map(channel => `
        <div class="environment-swatch-row"><label>${channelLabels[channel]}<input type="color" data-swatch="${channel}"></label>
          <small>${this.look?.palette?.[channel] ? 'Override' : 'Inherited'}</small>
          <button type="button" aria-label="Reset ${channelLabels[channel]} color" data-reset-swatch="${channel}" ${this.look?.palette?.[channel] ? '' : 'disabled'}>Reset</button></div>`).join('');
      for (const input of page.querySelectorAll('input')) input.value = this.look?.palette?.[input.dataset.swatch] ?? this.inheritedColor(input.dataset.swatch);
    } else if (this.page === 'surface') {
      page.innerHTML = `<div class="environment-surface-list">${[['Terrain', 'terrain'], ['Rock', 'rock']].map(([label, key]) => `
        <div><span>${label} <small>${this.look?.graphs?.[key] ? 'Custom graph' : 'Inherited'}</small></span><button type="button" data-graph-target="${key}">Edit Graph</button></div>`).join('')}</div>`;
    } else if (this.scope === 'area' && this.area) {
      page.innerHTML = `<label>Area name <input data-boundary="name" maxlength="64"></label>
        <label>Feather (m) <input data-boundary="feather" type="number" step="1" min="0" max="10000"></label>
        <div class="environment-actions"><button type="button" data-order="1">Raise</button><button type="button" data-order="-1">Lower</button>
        <button type="button" data-focus-area>Focus</button><button type="button" data-delete-area>Delete</button></div>`;
      page.querySelector('[data-boundary="name"]').value = this.area.name;
      page.querySelector('[data-boundary="feather"]').value = this.area.feather;
      const index = this.document.areas.indexOf(this.area);
      page.querySelector('[data-order="1"]').disabled = index === this.document.areas.length - 1;
      page.querySelector('[data-order="-1"]').disabled = index === 0;
    } else page.textContent = 'Choose Draw Area to mark a boundary.';
  }

  projectPoint(point, width, height, y = this.terrain.getCanonicalHeight(point.x, point.z)) {
    const camera = this.controller.activeCamera;
    const { originX, originZ } = this.terrain.floatingOrigin;
    project.set(point.x - originX, y + 0.35, point.z - originZ).project(camera);
    return { x: (project.x + 1) * width / 2, y: (1 - project.y) * height / 2, visible: project.z >= -1 && project.z <= 1 };
  }

  draw() {
    if (!this.active) return;
    const { overlay, context } = this;
    const width = overlay.clientWidth;
    const height = overlay.clientHeight;
    if (overlay.width !== width) overlay.width = width;
    if (overlay.height !== height) overlay.height = height;
    context.clearRect(0, 0, width, height);
    if (!width || !height) return;
    const points = this.drawing ?? this.drag?.points ?? (this.scope === 'area' ? this.area?.points : null);
    if (!points?.length) return;
    if (points !== this.cacheOutline?.points || this.cacheOutline?.mode !== this.mode) {
      const feather = this.drawing ? 0 : this.area?.feather ?? 0;
      this.cacheOutline = {
        points, mode: this.mode, samples: this.edgeSamples(points, !this.drawing),
        featherSamples: this.mode === 'mask' && feather && !this.drag ? this.featherSamples(points, feather) : [],
        vertices: points.map(point => this.terrain.getCanonicalHeight(point.x, point.z)),
      };
    }
    const { samples, featherSamples, vertices } = this.cacheOutline;
    context.strokeStyle = '#ffd184';
    context.lineWidth = 2;
    this.strokeSamples(context, samples, width, height);
    context.strokeStyle = '#ffc575aa';
    this.strokeSamples(context, featherSamples, width, height);
    if (this.mode === 'reshape' || this.drawing) {
      context.fillStyle = '#ffdc93';
      points.forEach((point, index) => {
        const p = this.projectPoint(point, width, height, vertices[index]);
        if (!p.visible) return;
        context.beginPath();
        context.arc(p.x, p.y, 5, 0, Math.PI * 2);
        context.fill();
      });
    }
  }

  edgeSamples(points, closed) {
    return points.slice(0, closed ? points.length : -1).map((a, index) => {
      const b = points[(index + 1) % points.length];
      const steps = Math.max(1, Math.min(24, Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 12)));
      return Array.from({ length: steps + 1 }, (_, step) => {
        const t = step / steps;
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        return { x, z, y: this.terrain.getCanonicalHeight(x, z) };
      });
    });
  }

  featherSamples(points, feather) {
    const edges = this.edgeSamples(points, true);
    return edges.flatMap(samples => samples.flatMap((a, index) => {
      if (index === 0 || index === samples.length - 1) return [];
      const b = samples[index + 1];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const dx = (b.z - a.z) / length * feather;
      const dz = (a.x - b.x) / length * feather;
      const directions = [1, -1];
      const sign = directions.find(side => boundaryWeight(points, feather, a.x + dx * side * 0.1, a.z + dz * side * 0.1) > 0);
      if (!sign) return [];
      const x = a.x + dx * sign;
      const z = a.z + dz * sign;
      if (boundaryWeight(points, feather, x, z) < 0.8) return [];
      return [[a, { x, z, y: this.terrain.getCanonicalHeight(x, z) }]];
    }));
  }

  strokeSamples(context, lines, width, height) {
    context.beginPath();
    for (const samples of lines) {
      let started = false;
      for (const point of samples) {
        const p = this.projectPoint(point, width, height, point.y);
        if (p.visible && started) context.lineTo(p.x, p.y);
        else if (p.visible) context.moveTo(p.x, p.y);
        started = p.visible;
      }
    }
    context.stroke();
  }

  dispose() {
    this.graph.close();
    this.clearPreview();
    this.abort.abort();
    this.unsubscribeMap();
    this.controller.onEnvironmentLooksChanged = null;
  }
}
