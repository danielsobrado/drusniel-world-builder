import { godRaysRange, grassColor, grassRange } from './rangeControls.js';

/** The Settings panel: world looks, map sources, custom GLBs, grass, god rays and biome scenery. */
export function settingsPanelMarkup() {
  return `
    <section class="panel tool-panel god-rays-settings" data-panel="settings" hidden>
      <div class="settings-group scene-settings">
        <div class="panel-head">
          <h2>World look presets</h2>
          <span class="panel-count">map + visuals</span>
        </div>
        <p>Named presets capture the active map reference, god rays, regional placement, custom GLBs, and every biome asset choice.</p>
        <label class="settings-select">
          <span>Available settings</span>
          <select data-role="scene-settings-preset">
            <option value="">Loading settings folder…</option>
          </select>
        </label>
        <label class="settings-select">
          <span>Preset name</span>
          <input data-role="scene-settings-name" type="text" maxlength="96" value="My world look" />
        </label>
        <div class="action-grid">
          <button class="action-button" type="button" data-action="load-scene-settings">Load selected</button>
          <button class="action-button" type="button" data-action="save-scene-settings">Save new</button>
          <button class="action-button" type="button" data-action="export-scene-settings">Export JSON</button>
          <button class="action-button" type="button" data-action="import-scene-settings">Local JSON</button>
        </div>
        <label class="settings-select settings-select--stacked">
          <span>Settings URL</span>
          <input data-role="scene-settings-url" type="url" placeholder="https://…/world-look.json" />
        </label>
        <button class="action-button action-button--wide" type="button" data-action="load-scene-settings-url">
          Load settings URL
        </button>
        <input data-role="scene-settings-file-input" type="file" accept="application/json,.json" hidden />
      </div>

      <div class="settings-group scene-settings">
        <h3>Map source</h3>
        <p>Load a bundled map from <code>maps/</code>, a local JSON file, or any CORS-enabled JSON URL.</p>
        <label class="settings-select">
          <span>Maps folder</span>
          <select data-role="scene-map-preset">
            <option value="">Loading maps folder…</option>
          </select>
        </label>
        <button class="action-button action-button--wide" type="button" data-action="load-scene-map">
          Load selected map
        </button>
        <label class="settings-select settings-select--stacked">
          <span>Map URL</span>
          <input data-role="scene-map-url" type="url" placeholder="https://…/azgaar-full.json" />
        </label>
        <div class="action-grid">
          <button class="action-button" type="button" data-action="load-scene-map-url">Load map URL</button>
          <button class="action-button" type="button" data-action="import">Load local map</button>
        </div>
      </div>

      <div class="settings-group scene-settings">
        <h3>Add GLB asset</h3>
        <p>URL and local GLBs become selectable variants after the one-time scene reload. KTX2/Meshopt assets use the shared renderer-aware loader.</p>
        <label class="settings-select">
          <span>Layer</span>
          <select data-role="scene-asset-layer">
            <option value="rocks">Rocks</option>
            <option value="bushes">Bushes</option>
            <option value="trees">Trees</option>
            <option value="groundDetails">Ground details</option>
            <option value="aquaticPlants">Aquatic plants</option>
            <option value="tropicalKit">Tropical plants</option>
          </select>
        </label>
        <label class="settings-select settings-select--stacked">
          <span>Display name</span>
          <input data-role="scene-asset-label" type="text" maxlength="96" placeholder="Granite rock" />
        </label>
        <label class="settings-select settings-select--stacked">
          <span>GLB URL</span>
          <input data-role="scene-asset-url" type="url" placeholder="https://…/rock.glb" />
        </label>
        <label class="settings-select">
          <span>Scale</span>
          <input data-role="scene-asset-scale" type="number" min="0.000001" max="10000" step="0.01" value="1" />
        </label>
        <div class="action-grid">
          <button class="action-button" type="button" data-action="add-scene-asset-url">Add URL GLB</button>
          <button class="action-button" type="button" data-action="add-scene-asset-local">Add local GLB</button>
        </div>
        <input data-role="scene-asset-file-input" type="file" accept="model/gltf-binary,.glb" hidden />
      </div>

      <div class="settings-group scene-settings">
        <h3>Grass blades</h3>
        <p>Blade silhouettes baked from the authored grass GLBs. Switching rebuilds resident chunk geometry, so expect one hitch per change, then a steady state to measure.</p>
        <label class="settings-select">
          <span>Profile set</span>
          <select data-role="grass-blade-profile">
            <option value="">Loading profiles…</option>
          </select>
        </label>
        <p class="settings-readout" data-role="grass-blade-readout">—</p>
      </div>

      <div class="panel-head">
        <h2>Grass tuning</h2>
        <span class="panel-count">live preview</span>
      </div>
      <p>
        Shared uniforms, so every chunk updates without a rebuild. Values baked
        into the clump mesh or the worker scatter — tilt, clump radius, blades
        per cell, the blade width range — are not here, because they cannot
        change without re-paging. Use <strong>Width scale</strong> to find a
        gauge, then fold it into <code>minWidth</code>/<code>maxWidth</code>.
      </p>

      <div class="settings-group" data-grass-section="shape">
        <h3>Shape</h3>
        ${grassRange('Min length', 'minLength', 0.02, 0.6, 0.005, 3)}
        ${grassRange('Max length', 'maxLength', 0.02, 1.2, 0.005, 3)}
        ${grassRange('Length skew', 'lengthSkew', 1, 10, 0.1, 2)}
        ${grassRange('Width scale', 'widthScale', 0.2, 3, 0.02, 2)}
        ${grassRange('Width spread', 'bladeWidthSpread', 0, 1, 0.01, 2)}
        ${grassRange('Width vs length', 'widthLengthCorrelation', 0, 1, 0.01, 2)}
      </div>

      <div class="settings-group" data-grass-section="lighting">
        <h3>Lighting</h3>
        ${grassRange('Brightness', 'brightness', 0.1, 2, 0.01, 2)}
        ${grassRange('Blade normal', 'bladeNormalStrength', 0, 1, 0.01, 2)}
        ${grassRange('Normal fade start', 'bladeNormalFadeStart', 1, 200, 1, 0)}
        ${grassRange('Normal fade end', 'bladeNormalFadeEnd', 2, 400, 1, 0)}
        ${grassRange('Root shade', 'rootShadeStrength', 0, 1, 0.01, 2)}
        ${grassRange('Root shade height', 'rootShadeHeight', 0.02, 1, 0.01, 2)}
        ${grassRange('Blade variation', 'bladeVariationStrength', 0, 1, 0.01, 2)}
        ${grassRange('Blade shade spread', 'bladeVariationShade', 0, 1, 0.01, 2)}
        ${grassRange('Patch strength', 'patchStrength', 0, 1, 0.01, 2)}
        ${grassRange('Backlight', 'translucencyStrength', 0, 4, 0.02, 2)}
        ${grassRange('Backlight focus', 'translucencyPower', 0.5, 16, 0.1, 1)}
        ${grassRange('Backlight tip bias', 'translucencyTipBias', 0, 1, 0.01, 2)}
      </div>

      <div class="settings-group" data-grass-section="colors">
        <h3>Colours</h3>
        ${grassColor('Base', 'colorBottom')}
        ${grassColor('Tip', 'colorTop')}
        ${grassColor('Variation cool', 'variationCool')}
        ${grassColor('Variation warm', 'variationWarm')}
        ${grassColor('Patch lush', 'patchLush')}
        ${grassColor('Patch dry', 'patchDry')}
        ${grassColor('Backlight', 'translucencyColor')}
      </div>

      <div class="settings-group" data-grass-section="wind">
        <h3>Wind</h3>
        ${grassRange('Strength', 'windStrength', 0, 0.6, 0.005, 3)}
        ${grassRange('Speed', 'windSpeed', 0, 5, 0.05, 2)}
        ${grassRange('Frequency', 'windFrequency', 0.02, 2, 0.01, 2)}
        ${grassRange('Turbulence', 'windTurbulence', 0, 0.5, 0.005, 3)}
        ${grassRange('Lean', 'windLean', 0, 0.5, 0.005, 3)}
        ${grassRange('Stiffness spread', 'windStiffnessRange', 0, 1, 0.01, 2)}
        ${grassRange('Tip flutter', 'flutterStrength', 0, 0.2, 0.001, 3)}
        ${grassRange('Flutter height', 'flutterHeightStart', 0, 1, 0.01, 2)}
        ${grassRange('Flutter fade start', 'flutterFadeStart', 1, 150, 1, 0)}
        ${grassRange('Flutter fade end', 'flutterFadeEnd', 2, 300, 1, 0)}
      </div>

      <div class="action-grid">
        <button class="action-button" type="button" data-action="copy-grass-tuning">Copy YAML</button>
        <button class="action-button" type="button" data-action="reset-grass-tuning">Reset</button>
      </div>

      <div class="panel-head">
        <h2>Post-processing</h2>
        <span class="panel-count">Phase 1 settings</span>
      </div>
      <div data-role="post-processing-settings"></div>

      <div class="panel-head">
        <h2>God rays</h2>
        <span class="panel-count">live preview</span>
      </div>
      <label class="settings-select">
        <span>Technique</span>
        <select data-god-rays-setting="technique">
          <option value="off">Off</option>
          <option value="cinematic">Gods' End</option>
          <option value="volumetric">Volumetric</option>
          <option value="screen-space">Screen-space</option>
        </select>
      </label>

      <div class="settings-group" data-god-rays-section="cinematic" hidden>
        <h3>Sunlit shafts</h3>
        <p>Soft light through silhouettes, with stronger shafts over snowy ground.</p>
        ${godRaysRange('Intensity', 'screenIntensity', 0, 3, 0.05, 2)}
      </div>

      <div class="settings-group" data-god-rays-section="screen-space">
        <h3>Screen-space shafts</h3>
        <p>Depth-driven HDR shafts composited before reflections and temporal anti-aliasing.</p>
        ${godRaysRange('Intensity', 'shaftIntensity', 0, 2, 0.01, 2)}
        <label class="settings-select">
          <span>Quality</span>
          <select data-god-rays-setting="shaftQuality">
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </label>
      </div>

      <div class="settings-group" data-god-rays-section="volumetric" hidden>
        <h3>Volumetric shadow</h3>
        <p>Raymarches the directional shadow map and concentrates scattering with exponential height fog.</p>
        ${godRaysRange('Intensity', 'volumetricIntensity', 0, 3, 0.05, 2)}
        ${godRaysRange('Resolution', 'volumetricResolutionScale', 0.25, 1, 0.05, 2)}
        ${godRaysRange('Ray steps', 'volumetricRaymarchSteps', 8, 96, 1, 0)}
        ${godRaysRange('Air density', 'volumetricDensity', 0.01, 2, 0.01, 2)}
        ${godRaysRange('Brightness limit', 'volumetricMaxDensity', 0.01, 1, 0.01, 2)}
        ${godRaysRange('Distance fade', 'volumetricDistanceAttenuation', 0.1, 6, 0.1, 1)}
        ${godRaysRange('Softness', 'volumetricBlurSoftness', 0, 2.5, 0.05, 2)}
        ${godRaysRange('Cloud influence', 'volumetricCloudInfluence', 0, 1, 0.01, 2)}
        <h3>Exponential height fog</h3>
        ${godRaysRange('Fog density', 'heightFogDensity', 0.0001, 0.08, 0.0005, 4)}
        ${godRaysRange('Base height', 'heightFogBaseHeight', -20, 60, 0.5, 1)}
        ${godRaysRange('Height falloff', 'heightFogFalloff', 0.001, 0.2, 0.002, 3)}
        ${godRaysRange('Max distance', 'heightFogMaxDistance', 20, 500, 5, 0)}
      </div>

      <div class="settings-group">
        <h3>Cloud transmission</h3>
        ${godRaysRange('Cloud occlusion', 'cloudOcclusion', 0, 1, 0.01, 2)}
      </div>

      <div class="settings-group biome-asset-settings">
        <h3>Biome scenery assets</h3>
        <p>Choose one authored look per biome, or keep the deterministic automatic mix.</p>
        <label class="settings-select">
          <span>Biome</span>
          <select data-role="biome-asset-biome"></select>
        </label>
        <div class="biome-asset-controls" data-role="biome-asset-controls"></div>
        <div class="action-grid">
          <button class="action-button" type="button" data-action="save-biome-config">Save config</button>
          <button class="action-button" type="button" data-action="load-biome-config">Load config</button>
          <button class="action-button" type="button" data-action="export-biome-config">Export JSON</button>
          <button class="action-button" type="button" data-action="import-biome-config">Import JSON</button>
        </div>
        <button class="action-button action-button--wide" type="button" data-action="reset-biome-config">
          Restore automatic mixes
        </button>
        <input
          data-role="biome-config-file-input"
          type="file"
          accept="application/json,.json"
          hidden
        />
      </div>
    </section>
  `;
}
