/** The element a panel's markup names with `data-role`. */
export function elementByRole(root, role) {
  return root.querySelector(`[data-role="${role}"]`);
}

/** Hand each picked file to `handle`; clearing the input lets the same file be picked again. */
export function onFilePicked(input, handle) {
  input.addEventListener('change', () => {
    const [file] = input.files;
    input.value = '';
    if (file) void handle(file);
  });
}

/** The selector for `data-*` attributes a dataset key names. */
function dataSelector(key) {
  return `[data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}]`;
}

/** Give `run` the data attribute of whichever button under `container` is clicked. */
export function onButton(container, key, run) {
  container.addEventListener('click', (event) => {
    const button = event.target.closest(dataSelector(key));
    if (button) run(button.dataset[key]);
  });
}

/** Mark as active the buttons under `container` whose data attribute equals `value`. */
export function markActive(container, key, value) {
  for (const button of container.querySelectorAll(dataSelector(key))) {
    button.classList.toggle('is-active', button.dataset[key] === String(value));
  }
}

/** Show a slider's value beside it, at the precision its markup asks for. */
export function updateRangeOutput(root, control, { outputAttribute, setting }) {
  const output = root.querySelector(`[${outputAttribute}="${setting}"]`);
  if (!output) return;
  output.value = Number(control.value).toFixed(Number(control.dataset.precision ?? 2));
}
