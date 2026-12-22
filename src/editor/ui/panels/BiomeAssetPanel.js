import { exportJson, importJson, loadFromBrowser, saveToBrowser } from '../../storage.js';
import { escapeHtml } from '../markup.js';
import { elementByRole, onFilePicked } from './panelElements.js';

function layerOptions(layer, tileId, selected) {
  return layer.options
    .filter(({ tileIds }) => !tileIds || tileIds.has(tileId))
    .map(({ key, label }) => `
              <option
                value="${escapeHtml(key)}"
                ${selected === key ? 'selected' : ''}
              >${escapeHtml(label)}</option>
            `).join('');
}

/**
 * Which authored look each scenery layer takes in each biome.
 *
 * Its actions do nothing until `attach` supplies the palette.
 */
export class BiomeAssetPanel {
  constructor({ root, tiles, selectedTileId, storageKey, notify }) {
    this.tiles = tiles;
    this.selectedTileId = selectedTileId;
    this.storageKey = storageKey;
    this.notify = notify;
    this.palette = null;
    this.biomeSelect = elementByRole(root, 'biome-asset-biome');
    this.controls = elementByRole(root, 'biome-asset-controls');
    this.fileInput = elementByRole(root, 'biome-config-file-input');

    const withPalette = (action) => async () => {
      if (this.palette) await action.call(this);
    };
    this.actions = {
      'save-biome-config': withPalette(this.save),
      'load-biome-config': withPalette(this.load),
      'export-biome-config': withPalette(this.export),
      'import-biome-config': () => this.fileInput.click(),
      'reset-biome-config': withPalette(this.reset),
    };
  }

  bind() {
    this.biomeSelect.addEventListener('change', () => {
      this.selectedTileId = Number(this.biomeSelect.value);
      this.renderControls();
    });
    this.controls.addEventListener('change', (event) => {
      const select = event.target.closest('[data-biome-asset-layer]');
      if (select && this.palette) this.choose(select.dataset.biomeAssetLayer, select.value);
    });
    onFilePicked(this.fileInput, (file) => this.import(file));
  }

  attach(palette) {
    this.palette = palette;
    this.renderBiomes();
    palette.subscribe(() => this.renderControls());
  }

  setTiles(tiles) {
    this.tiles = tiles;
    this.renderBiomes();
  }

  renderBiomes() {
    if (!this.tiles.some(({ id }) => id === this.selectedTileId)) {
      this.selectedTileId = this.tiles[0]?.id ?? 0;
    }
    this.biomeSelect.innerHTML = this.tiles.map((tile) => `
      <option value="${tile.id}">
        ${escapeHtml(tile.icon)} ${escapeHtml(tile.label)} · ID ${tile.id}
      </option>
    `).join('');
    this.biomeSelect.value = String(this.selectedTileId);
    this.renderControls();
  }

  renderControls() {
    if (!this.palette) return;
    const tileId = this.selectedTileId;
    this.controls.innerHTML = this.palette.listLayers().map((layer) => {
      const enabled = layer.eligibleTileIds.has(tileId);
      const selected = this.palette.getSelection(tileId, layer.id);
      return `
        <label class="settings-select">
          <span>
            ${escapeHtml(layer.label)}
            ${enabled ? '' : '<small>Not placed in this biome</small>'}
          </span>
          <select
            data-biome-asset-layer="${escapeHtml(layer.id)}"
            ${enabled ? '' : 'disabled'}
          >
            <option value="" ${selected === '' ? 'selected' : ''}>Automatic mix</option>
            ${layerOptions(layer, tileId, selected)}
          </select>
        </label>
      `;
    }).join('');
  }

  choose(layerId, optionKey) {
    try {
      this.palette.setSelection(this.selectedTileId, layerId, optionKey);
      const tile = this.tiles.find(({ id }) => id === this.selectedTileId);
      this.notify(`${tile?.label ?? 'Biome'} scenery updated.`);
    } catch (error) {
      this.renderControls();
      this.notify(error.message, true);
    }
  }

  async save() {
    await saveToBrowser(this.storageKey, this.palette.toDocument());
    this.notify('Biome scenery configuration saved in this browser.');
  }

  async load() {
    const document = await loadFromBrowser(this.storageKey);
    if (!document) {
      this.notify('No saved biome scenery configuration exists yet.');
      return;
    }
    this.palette.replaceDocument(document);
    this.notify('Biome scenery configuration loaded.');
  }

  export() {
    exportJson(this.palette.toDocument(), `simcity-dnd-biome-assets-${Date.now()}.json`);
    this.notify('Biome scenery configuration exported.');
  }

  async import(file) {
    if (!this.palette) return;
    try {
      this.palette.replaceDocument(await importJson(file));
      this.notify('Biome scenery configuration imported.');
    } catch (error) {
      this.notify(error.message, true);
    }
  }

  reset() {
    if (!window.confirm('Restore the automatic asset mix for every biome?')) return;
    this.palette.reset();
    this.notify('Automatic biome asset mixes restored.');
  }
}
