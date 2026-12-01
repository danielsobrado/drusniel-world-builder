export class EnvironmentGraphPanel {
  constructor(host, options) {
    this.options = options;
    this.element = document.createElement('section');
    this.element.className = 'environment-graph workspace-chrome';
    this.element.dataset.captureUi = '';
    this.element.hidden = true;
    this.revision = 0;
    host.append(this.element);
  }

  async open(target, graph, name, { maximized = false } = {}) {
    this.close();
    const revision = ++this.revision;
    this.target = target;
    this.element.hidden = false;
    this.element.classList.toggle('maximized', maximized);
    this.element.innerHTML = '<header><strong>Material Lab</strong><button type="button">Cancel</button></header><p role="status">Loading Material Lab…</p>';
    this.element.querySelector('button').onclick = this.options.cancel;
    try {
      const { mountMaterialLab } = await import('./MaterialLab.jsx');
      if (revision !== this.revision) return;
      this.element.replaceChildren();
      this.unmount = mountMaterialLab(this.element, {
        initial: graph, target, name, maximized, config: this.options.config, renderer: this.options.renderer,
        canPreviewWorld: this.options.canPreviewWorld(), previewWorld: this.options.preview, restoreWorld: this.options.restore,
        onApply: this.options.apply, onClose: this.options.cancel,
        onMaximize: full => this.element.classList.toggle('maximized', full),
      });
    } catch (error) {
      if (revision !== this.revision) return;
      const status = this.element.querySelector('[role="status"]') ?? this.element.appendChild(document.createElement('p'));
      status.setAttribute('role', 'status');
      status.textContent = `The lab could not load. ${error.message}`;
    }
  }

  close() {
    this.revision += 1;
    this.element.hidden = true;
    this.element.classList.remove('maximized');
    this.unmount?.();
    this.unmount = null;
    this.element.replaceChildren();
  }
}
