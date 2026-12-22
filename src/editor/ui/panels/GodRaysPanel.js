import { createPostProcessingSettingsPanel } from '../../settings/PostProcessingSettingsPanel.js';
import { elementByRole, updateRangeOutput } from './panelElements.js';

const OFF = 'off';
const SCREEN_SPACE = 'screen-space';
/** Techniques the god-ray effect draws itself, rather than post-processing. */
const EFFECT_TECHNIQUES = Object.freeze(['volumetric', 'cinematic']);
const TECHNIQUE_LABELS = Object.freeze({
  volumetric: 'volumetric shadow',
  cinematic: "Gods' End",
  [SCREEN_SPACE]: 'screen-space',
});
const SHAFT_QUALITY_LEVELS = Object.freeze({
  low: { resolutionScale: 0.35, samples: 12 },
  medium: { resolutionScale: 0.5, samples: 24 },
  high: { resolutionScale: 0.75, samples: 40 },
});

function effectTechnique(settings) {
  return settings?.enabled && EFFECT_TECHNIQUES.includes(settings.technique)
    ? settings.technique
    : null;
}

function shaftQualityOf(shafts) {
  if (!shafts) return 'medium';
  if (shafts.samples >= 36 || shafts.resolutionScale >= 0.7) return 'high';
  if (shafts.samples <= 16 && shafts.resolutionScale <= 0.4) return 'low';
  return 'medium';
}

/**
 * The god-ray controls and the post-processing panel beside them.
 *
 * One technique picker covers two owners: the volumetric and cinematic rays
 * belong to the god-ray effect, screen-space shafts to the post-processing
 * store. This panel keeps the two from drawing at once.
 */
export class GodRaysPanel {
  constructor({ root, postProcessingDefaults, onTechniqueChange = () => {} }) {
    this.root = root;
    this.onTechniqueChange = onTechniqueChange;
    this.postProcessingDefaults = postProcessingDefaults;
    this.postProcessingRoot = elementByRole(root, 'post-processing-settings');
    this.controls = [...root.querySelectorAll('[data-god-rays-setting]')];
    this.sections = [...root.querySelectorAll('[data-god-rays-section]')];
    this.technique = OFF;
    this.effect = null;
    this.store = null;
    this.postProcessingPanel = null;
    this.unsubscribeStore = null;
  }

  bind(settingsPanel) {
    settingsPanel.addEventListener('input', (event) => {
      const control = event.target.closest('[data-god-rays-setting]');
      if (control && this.effect) this.onInput(control);
    });
  }

  attachEffect(effect) {
    this.effect = effect;
    const settings = effect?.getSettings?.();
    this.applyTechnique(settings?.enabled ? settings.technique : OFF, { markCustom: false });
    this.render();
  }

  attachPostProcessing(store) {
    this.dispose();
    this.store = store;
    this.postProcessingPanel = createPostProcessingSettingsPanel({
      root: this.postProcessingRoot,
      store,
      defaults: this.postProcessingDefaults,
    });
    this.unsubscribeStore = store.subscribe((settings) => {
      const shaftsEnabled = settings.screenSpaceShafts.enabled === true;
      if (shaftsEnabled !== (this.technique === SCREEN_SPACE)) {
        this.setTechnique(shaftsEnabled
          ? SCREEN_SPACE
          : effectTechnique(this.effect?.getSettings?.()) ?? OFF);
      }
      this.syncEffect(settings);
      this.render();
    });
  }

  /** Adopt the effect settings a loaded world brought with it. */
  syncSettings(settings) {
    if (!settings) return;
    const shaftsEnabled = this.store?.get()?.screenSpaceShafts?.enabled === true
      || (settings.enabled && settings.technique === SCREEN_SPACE);
    const technique = effectTechnique(settings) ?? (shaftsEnabled ? SCREEN_SPACE : OFF);
    this.applyTechnique(technique, { markCustom: false });
    this.render();
  }

  describe() {
    return this.technique === OFF
      ? 'God rays disabled'
      : `God rays · ${TECHNIQUE_LABELS[this.technique]}`;
  }

  onInput(control) {
    const key = control.dataset.godRaysSetting;
    const value = control.tagName === 'SELECT' ? control.value : Number(control.value);
    if (key === 'technique') {
      this.applyTechnique(value);
    } else if (key === 'shaftIntensity') {
      this.store?.set({ screenSpaceShafts: { intensity: value } }, { coalesce: true });
    } else if (key === 'shaftQuality') {
      this.setShaftQuality(value);
    } else {
      this.effect.setSettings({ [key]: value });
    }
    this.updateOutput(control);
    this.render();
  }

  /** Adopt `technique`, and say so when it is a change: the status bar names it. */
  setTechnique(technique) {
    if (technique === this.technique) return;
    this.technique = technique;
    this.onTechniqueChange();
  }

  applyTechnique(technique, { markCustom = true } = {}) {
    if (technique !== OFF && !Object.hasOwn(TECHNIQUE_LABELS, technique)) return;
    this.setTechnique(technique);
    this.syncEffect();
    const enabled = technique === SCREEN_SPACE;
    if (this.store && this.store.get()?.screenSpaceShafts?.enabled !== enabled) {
      this.store.set({ screenSpaceShafts: { enabled } }, { markCustom });
    }
  }

  setShaftQuality(quality) {
    const level = SHAFT_QUALITY_LEVELS[quality];
    if (level) this.store?.set({ screenSpaceShafts: level });
  }

  /** Give the effect the technique that is its to draw, or switch it off. */
  syncEffect(postSettings = this.store?.get()) {
    if (!this.effect || !postSettings) return;
    if (this.technique === SCREEN_SPACE) {
      // With post-processing off nothing else would draw the shafts.
      this.effect.setSettings({ technique: SCREEN_SPACE, enabled: postSettings.enabled !== true });
    } else if (EFFECT_TECHNIQUES.includes(this.technique)) {
      this.effect.setSettings({ technique: this.technique, enabled: true });
    } else {
      this.effect.setSettings({ enabled: false });
    }
  }

  currentSettings() {
    const shafts = this.store?.get()?.screenSpaceShafts;
    return {
      ...this.effect?.getSettings?.(),
      technique: this.technique,
      shaftIntensity: shafts?.intensity,
      shaftQuality: shaftQualityOf(shafts),
    };
  }

  render() {
    const settings = this.currentSettings();
    for (const control of this.controls) {
      const value = settings[control.dataset.godRaysSetting];
      if (value === undefined) continue;
      control.value = String(value);
      this.updateOutput(control);
    }
    for (const section of this.sections) {
      section.hidden = section.dataset.godRaysSection !== settings.technique;
    }
  }

  updateOutput(control) {
    updateRangeOutput(this.root, control, {
      outputAttribute: 'data-god-rays-output',
      setting: control.dataset.godRaysSetting,
    });
  }

  dispose() {
    this.postProcessingPanel?.dispose();
    this.unsubscribeStore?.();
  }
}
