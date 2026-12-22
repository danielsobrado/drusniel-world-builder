import { elementByRole, updateRangeOutput } from './panelElements.js';

/** The live grass sliders and the blade-profile switch. */
export class GrassPanel {
  constructor({ root, notify }) {
    this.root = root;
    this.notify = notify;
    this.controls = [...root.querySelectorAll('[data-grass-setting]')];
    this.profileSelect = elementByRole(root, 'grass-blade-profile');
    this.readout = elementByRole(root, 'grass-blade-readout');
    this.tuning = null;
    this.bladeProfiles = null;
  }

  bind(settingsPanel) {
    this.profileSelect.addEventListener('change', () => {
      if (this.bladeProfiles?.select(this.profileSelect.value)) this.updateReadout();
    });
    settingsPanel.addEventListener('input', (event) => {
      const control = event.target.closest('[data-grass-setting]');
      if (control && this.tuning) this.onInput(control);
    });
    settingsPanel.addEventListener('click', (event) => {
      const action = event.target.closest('[data-action]')?.dataset.action;
      if (!this.tuning) return;
      if (action === 'reset-grass-tuning') this.reset();
      else if (action === 'copy-grass-tuning') this.copyYaml();
    });
  }

  attachTuning(tuning) {
    this.tuning = tuning;
    this.syncControls(tuning?.getSettings?.());
  }

  /**
   * Hands the Settings control the live blade-profile pool.
   *
   * Called after the manifest resolves, so the list reflects what was actually
   * baked: a set naming profiles the manifest does not carry is still offered, but
   * labelled, because a missing build artifact should not look like a missing
   * feature.
   */
  attachBladeProfiles(pool) {
    this.bladeProfiles = pool;
    this.renderBladeProfiles();
  }

  renderBladeProfiles() {
    if (!this.bladeProfiles) return;
    const state = this.bladeProfiles.describe();
    this.profileSelect.innerHTML = state.sets.map((set) => {
      const suffix = set.complete ? '' : ` (${set.resolved}/${set.requested} baked)`;
      return `<option value="${set.id}">${set.label}${suffix}</option>`;
    }).join('');
    this.profileSelect.value = state.setId;
    this.updateReadout();
  }

  /** Blade shape is baked per vertex, so the cost of a set is its triangle count —
   *  reported next to the switch so a comparison does not need the QA harness. */
  updateReadout(stats = null) {
    if (!this.bladeProfiles) return;
    const state = this.bladeProfiles.describe();
    const parts = [];
    if (state.manifestError) parts.push(`manifest unavailable (${state.manifestError})`);
    parts.push(`shapes: ${state.activeProfiles.join(', ') || 'none'}`);
    // The switch is the default, not the whole story: a mapped biome overrides it
    // per chunk, and a readout that only named the selected set would look wrong
    // the moment you stood in a wetland.
    const mapped = Object.keys(state.biomeSets ?? {});
    if (mapped.length > 0) parts.push(`${mapped.length} biomes override`);
    if (stats?.clumps) parts.push(`${stats.clumps.toLocaleString()} clumps/chunk`);
    if (stats?.blades) parts.push(`${stats.blades.toLocaleString()} blades/chunk`);
    if (stats?.triangles) parts.push(`${stats.triangles.toLocaleString()} tris/chunk`);
    if (Number.isFinite(stats?.fps)) parts.push(`${stats.fps.toFixed(1)} fps`);
    this.readout.textContent = parts.join(' · ');
  }

  onInput(control) {
    const isColor = Boolean(control.dataset.grassColor);
    this.tuning.setSettings({
      [control.dataset.grassSetting]: isColor ? control.value : Number(control.value),
    });
    if (!isColor) this.updateOutput(control);
  }

  reset() {
    this.syncControls(this.tuning.reset());
    this.notify('Grass tuning reset to the config values.');
  }

  copyYaml() {
    // Tuning lives in uniforms, so it is gone on reload. The YAML fragment is how
    // a session at the sliders becomes a config change rather than a lost hour.
    navigator.clipboard?.writeText(this.tuning.toYaml()).then(
      () => this.notify('Grass tuning YAML copied.'),
      () => this.notify('Could not reach the clipboard.', true),
    );
  }

  syncControls(settings) {
    if (!settings) return;
    for (const control of this.controls) {
      const value = settings[control.dataset.grassSetting];
      if (value === undefined) continue;
      control.value = String(value);
      this.updateOutput(control);
    }
  }

  updateOutput(control) {
    updateRangeOutput(this.root, control, {
      outputAttribute: 'data-grass-output',
      setting: control.dataset.grassSetting,
    });
  }
}
