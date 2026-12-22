import { WORLD_MAP_LAYER_TOGGLES, WORLD_MAP_PRESETS } from './worldMapVector.js';

function presetOptions() {
  return WORLD_MAP_PRESETS
    .map(({ id, label }) => `<option value="${id}">${label}</option>`)
    .join('');
}

function layerControls() {
  return WORLD_MAP_LAYER_TOGGLES
    .map(({ id, label }) => `
        <label class="world-map-layer-toggle">
          <input type="checkbox" data-layer="${id}">
          <span>${label}</span>
        </label>
      `)
    .join('');
}

/** The world map overlay's contents. */
export function worldMapMarkup() {
  return `
      <div class="world-map-panel">
        <div class="world-map-header">
          <h2>World Map</h2>
          <div class="world-map-hint" data-role="world-map-hint">
            Click to travel · drag to pan · scroll to zoom · Esc to close
          </div>
          <button type="button" class="world-map-close" data-role="world-map-close" aria-label="Close world map">✕</button>
        </div>
        <div class="world-map-toolbar" data-role="world-map-toolbar" hidden>
          <label class="world-map-preset">
            <span>View</span>
            <select data-role="world-map-preset">${presetOptions()}</select>
          </label>
          <div class="world-map-layer-controls">${layerControls()}</div>
          <div class="world-map-zoom-controls">
            <button type="button" data-role="world-map-zoom-out" aria-label="Zoom out">−</button>
            <output data-role="world-map-zoom-level">1×</output>
            <button type="button" data-role="world-map-zoom-in" aria-label="Zoom in">+</button>
            <button type="button" data-role="world-map-zoom-reset">Fit</button>
          </div>
        </div>
        <div class="world-map-body" data-role="world-map-body">
          <svg class="world-map-vector" data-role="world-map-vector" aria-label="Detailed world map" hidden></svg>
          <canvas class="world-map-canvas" data-role="world-map-canvas"></canvas>
          <div class="world-map-empty" data-role="world-map-empty" hidden>
            Import an Azgaar map to use the world map.
          </div>
          <div class="world-map-legacy-notice" data-role="world-map-legacy-notice" hidden></div>
          <div class="world-map-tooltip" data-role="world-map-tooltip" hidden></div>
        </div>
      </div>
    `;
}
