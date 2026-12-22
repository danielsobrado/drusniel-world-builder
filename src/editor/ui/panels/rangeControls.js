/** A labelled slider with a live readout, addressed by `data-<kind>-setting`. */
function rangeControl(kind, label, setting, minimum, maximum, step, precision) {
  return `
      <label class="settings-range">
        <span>${label}</span>
        <output data-${kind}-output="${setting}">—</output>
        <input
          type="range"
          min="${minimum}"
          max="${maximum}"
          step="${step}"
          data-${kind}-setting="${setting}"
          data-precision="${precision}"
        />
      </label>
    `;
}

export function grassRange(...options) {
  return rangeControl('grass', ...options);
}

export function godRaysRange(...options) {
  return rangeControl('god-rays', ...options);
}

export function grassColor(label, setting) {
  return `
      <label class="settings-select">
        <span>${label}</span>
        <input type="color" data-grass-setting="${setting}" data-grass-color="1" />
      </label>
    `;
}
