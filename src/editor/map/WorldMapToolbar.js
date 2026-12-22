const ZOOM_STEP = 1.6;

/** The preset, layer and zoom controls above the vector map. They hold no state of their own. */
export class WorldMapToolbar {
  constructor({ element, signal, onPreset, onLayer, onZoom, onFit }) {
    const byRole = (role) => element.querySelector(`[data-role="world-map-${role}"]`);
    this.element = element;
    this.preset = byRole('preset');
    this.zoomLevel = byRole('zoom-level');
    this.layerInputs = [...element.querySelectorAll('[data-layer]')];

    this.preset.addEventListener('change', () => onPreset(this.preset.value), { signal });
    for (const input of this.layerInputs) {
      input.addEventListener('change', () => onLayer(input.dataset.layer, input.checked), { signal });
    }
    byRole('zoom-in').addEventListener('click', () => onZoom(ZOOM_STEP), { signal });
    byRole('zoom-out').addEventListener('click', () => onZoom(1 / ZOOM_STEP), { signal });
    byRole('zoom-reset').addEventListener('click', onFit, { signal });
  }

  show(visible) {
    this.element.hidden = !visible;
  }

  showChoices(preset, layers) {
    this.preset.value = preset;
    for (const input of this.layerInputs) input.checked = Boolean(layers[input.dataset.layer]);
  }

  showZoom(zoom) {
    this.zoomLevel.value = `${zoom < 10 ? zoom.toFixed(1) : Math.round(zoom)}×`;
  }
}
