import { MINIMAP_SIZE } from '../../constants.js';
import { settingsPanelMarkup } from './settingsPanelMarkup.js';

/** The editor page: the sidebar's panels, and the viewport with its status bars. */
export function editorShellMarkup({ config, minimapCells }) {
  return `
    <div class="editor-shell">
      <aside class="sidebar" aria-label="World editor tools">
        <header class="sidebar-header">
          <span class="sidebar-header__mark" aria-hidden="true">⚔️</span>
          <div class="sidebar-header__text">
            <h1>Drusniel World</h1>
            <p>Infinite terrain and settlement editor</p>
          </div>
        </header>

        <nav class="panel panel--tools" aria-label="Editor mode">
          <div class="tool-row" data-role="tool-row">
            <button class="tool-button" type="button" data-tool="terrain">
              <span class="tool-button__icon" aria-hidden="true">⛰️</span>Terrain
            </button>
            <button class="tool-button" type="button" data-tool="object">
              <span class="tool-button__icon" aria-hidden="true">🏠</span>Objects
            </button>
            <button class="tool-button" type="button" data-tool="construction">
              <span class="tool-button__icon" aria-hidden="true">🏰</span>Build
            </button>
            <button class="tool-button" type="button" data-tool="select">
              <span class="tool-button__icon" aria-hidden="true">🎯</span>Select
            </button>
            <button class="tool-button" type="button" data-tool="settings">
              <span class="tool-button__icon" aria-hidden="true">⚙️</span>Settings
            </button>
            <button class="tool-button tool-button--workshop" type="button" data-tool="workshop">
              <span class="tool-button__icon" aria-hidden="true">🛠️</span>Workshop
            </button>
          </div>
        </nav>

        <section class="panel tool-panel" data-panel="terrain">
          <div class="panel-head">
            <h2>Terrain operation</h2>
            <span class="panel-count">strength ${config.terrain.sculptStrength}</span>
          </div>
          <div class="terrain-mode-row" data-role="terrain-mode-row">
            <button class="tool-button" type="button" data-terrain-mode="paint">Paint</button>
            <button class="tool-button" type="button" data-terrain-mode="raise">Raise</button>
            <button class="tool-button" type="button" data-terrain-mode="lower">Lower</button>
            <button class="tool-button" type="button" data-terrain-mode="smooth">Smooth</button>
          </div>
          <div data-role="tile-tools">
            <h2 class="panel-subheading">Terrain tiles</h2>
            <div class="tile-palette" data-role="tile-palette"></div>
          </div>
          <h2 class="panel-subheading">Brush size</h2>
          <div class="brush-row" data-role="brush-row"></div>
        </section>

        <section class="panel tool-panel" data-panel="object" hidden>
          <div class="panel-head">
            <h2>Place objects</h2>
            <span class="panel-count" data-role="object-total"></span>
          </div>
          <label class="search-field">
            <span class="search-field__icon" aria-hidden="true">🔍</span>
            <input
              class="search-field__input"
              type="search"
              data-role="object-search"
              placeholder="Search objects"
              aria-label="Search objects"
              autocomplete="off"
            />
          </label>
          <div class="chip-row" data-role="object-categories"></div>
          <div class="object-palette" data-role="object-palette"></div>
          <button class="action-button action-button--wide" type="button" data-action="rotate-placement">
            Rotate preview <kbd>R</kbd>
          </button>
          <p class="panel-note" data-role="placement-info">Rotation 0°</p>
        </section>

        <section class="panel tool-panel" data-panel="construction" hidden>
          <div class="panel-head">
            <h2>Live construction</h2>
            <span class="panel-count" data-role="construction-total">0</span>
          </div>
          <div class="terrain-mode-row" data-role="construction-mode-row">
            <button class="tool-button" type="button" data-construction-mode="draw">Draw curve</button>
            <button class="tool-button" type="button" data-construction-mode="edit">Edit anchors</button>
          </div>
          <label class="panel-note">
            Wall height
            <input data-role="construction-height" type="number" min="0.5" max="30" step="0.25" value="3.5" />
          </label>
          <label class="panel-note">
            Thickness
            <input data-role="construction-thickness" type="number" min="0.1" max="10" step="0.1" value="0.8" />
          </label>
          <p class="panel-note">Choose Draw, Line or Circle, then drag across the ground. Select a wall to move it or drag its nodes to bend it.</p>
          <div class="selection-card" data-role="selected-construction">No live construction selected.</div>
          <button class="action-button action-button--wide action-button--danger" type="button" data-action="delete-construction">
            Delete construction
          </button>
        </section>

        <section class="panel tool-panel" data-panel="select" hidden>
          <h2>Selected object</h2>
          <div class="selection-card" data-role="selected-object">Click a placed object.</div>
          <div class="action-grid">
            <button class="action-button" type="button" data-action="move-selected">Move</button>
            <button class="action-button" type="button" data-action="rotate-selected">Rotate</button>
            <button class="action-button action-button--danger" type="button" data-action="delete-selected">Delete</button>
          </div>
        </section>

        ${settingsPanelMarkup()}

        <section class="panel">
          <h2>World actions</h2>
          <div class="action-grid">
            <button class="action-button" type="button" data-action="undo">Undo</button>
            <button class="action-button" type="button" data-action="redo">Redo</button>
            <button class="action-button" type="button" data-action="save">Save</button>
            <button class="action-button" type="button" data-action="load">Load</button>
            <button class="action-button" type="button" data-action="export">Export</button>
            <button class="action-button" type="button" data-action="import">Import</button>
            <button class="action-button" type="button" data-action="new">Clear edits</button>
            <button class="action-button" type="button" data-action="camera">Reset view</button>
          </div>
          <input data-role="file-input" type="file" accept="application/json,.json" hidden />
        </section>

        <section class="panel panel--minimap">
          <h2>Local overview</h2>
          <div class="minimap-frame">
            <canvas data-role="minimap" width="${MINIMAP_SIZE}" height="${MINIMAP_SIZE}"></canvas>
            <div class="minimap-burgs" data-role="minimap-burgs" aria-hidden="true"></div>
          </div>
          <p class="panel-note">${minimapCells} × ${minimapCells} cells around the active view.</p>
        </section>

        <details class="panel panel--collapsible" open>
          <summary class="panel-summary"><h2>Controls</h2></summary>
          <ul class="help-list">
            <li><kbd>T / O / V</kbd> Terrain, objects, select</li>
            <li><kbd>P / U</kbd> Paint or raise terrain</li>
            <li><kbd>J / K</kbd> Lower or smooth terrain</li>
            <li><kbd>Left drag</kbd> Apply terrain brush</li>
            <li><kbd>Left click</kbd> Place or select object</li>
            <li><kbd>R</kbd> Rotate preview or selection</li>
            <li><kbd>Delete</kbd> Remove selected object</li>
            <li><kbd>Space drag</kbd> Pan map</li>
            <li><kbd>Right drag</kbd> Rotate view</li>
            <li><kbd>Wheel</kbd> Zoom</li>
            <li><kbd>1–0</kbd> Select terrain tile</li>
          </ul>
        </details>
      </aside>

      <main class="viewport-shell" data-role="viewport">
        <div class="topbar">
          <span>Unbounded world</span>
          <span>${config.world.chunkSize} × ${config.world.chunkSize} cell chunks</span>
          <span data-role="streaming-status">Streaming —</span>
          <span data-role="object-count">0 objects</span>
          <span data-role="construction-count">0 constructions</span>
        </div>
        <div class="toast" data-role="toast" aria-live="polite"></div>
        <div class="statusbar">
          <span data-role="coordinates">Cell —</span>
          <span data-role="hover-height">Height —</span>
          <span data-role="hover-tile">Tile —</span>
          <span data-role="hover-object">Object —</span>
          <span data-role="selection">Terrain —</span>
        </div>
      </main>
    </div>
  `;
}
