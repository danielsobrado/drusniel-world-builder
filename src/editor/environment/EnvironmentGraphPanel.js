import { GRAPH_NODES, MAX_NODES, compileEnvironmentGraph, graphAllows, graphInputType } from './EnvironmentLooks.js';

const heading = { terrain: 'Terrain', rock: 'Rock' };
const outputs = [['Base color', 'color', 'color'], ['Roughness', 'roughness', 'float']];
const nodeId = () => crypto.randomUUID();

export class EnvironmentGraphPanel {
  constructor(host, { preview, apply, cancel }) {
    this.preview = preview;
    this.apply = apply;
    this.cancel = cancel;
    this.element = document.createElement('section');
    this.element.className = 'environment-graph workspace-chrome';
    this.element.dataset.captureUi = '';
    this.element.hidden = true;
    this.element.innerHTML = `
      <header>
        <strong></strong>
        <input type="search" placeholder="Find node…" aria-label="Find a node">
        <select aria-label="Node to add"></select>
        <button type="button" data-graph="add">Add node</button>
        <button type="button" data-graph="maximize" aria-pressed="false">Maximize</button>
        <button type="button" data-graph="reset">Inherit</button>
        <button type="button" data-graph="cancel">Cancel</button>
        <button type="button" data-graph="apply" class="environment-primary">Apply</button>
      </header>
      <div class="environment-graph-scroll" tabindex="0" aria-label="Shader graph canvas">
        <div class="environment-graph-canvas"></div>
      </div>
      <p role="status"></p>`;
    host.append(this.element);
    this.title = this.element.querySelector('strong');
    this.catalog = this.element.querySelector('select');
    this.search = this.element.querySelector('input[type="search"]');
    this.canvas = this.element.querySelector('.environment-graph-canvas');
    this.scroller = this.canvas.parentElement;
    this.message = this.element.querySelector('[role="status"]');
    this.applyButton = this.element.querySelector('[data-graph="apply"]');
    this.element.addEventListener('click', (event) => this.onClick(event));
    this.element.addEventListener('input', (event) => this.onInput(event));
    this.canvas.addEventListener('pointerdown', (event) => this.startDrag(event));
    this.search.addEventListener('input', () => this.filterCatalog());
  }

  open(target, graph, name) {
    this.target = target;
    this.graph = structuredClone(graph ?? { nodes: [], outputs: {} });
    this.title.textContent = `${name} / ${heading[target]} graph`;
    this.search.value = '';
    this.filterCatalog();
    this.element.hidden = false;
    this.render();
    this.check();
    this.catalog.focus();
  }

  filterCatalog() {
    const query = this.search.value.trim().toLowerCase();
    const options = Object.entries(GRAPH_NODES).filter(([kind, [label]]) =>
      graphAllows(kind, this.target) && label.toLowerCase().includes(query));
    this.catalog.replaceChildren(...options.sort(([, a], [, b]) => a[0].localeCompare(b[0]))
      .map(([kind, [label]]) => new Option(label, kind)));
    this.element.querySelector('[data-graph="add"]').disabled = !this.catalog.value || this.graph.nodes.length >= MAX_NODES;
  }

  close() {
    this.element.hidden = true;
    this.element.classList.remove('maximized');
    const button = this.element.querySelector('[data-graph="maximize"]');
    button.setAttribute('aria-pressed', 'false');
    button.textContent = 'Maximize';
    this.scroller.scrollTo(0, 0);
  }

  onClick(event) {
    const button = event.target.closest('button');
    const action = button?.dataset.graph;
    if (!action) return;
    const key = button.closest('[data-node]')?.dataset.node;
    if (action === 'add') {
      const existing = this.graph.nodes.length;
      if (existing >= MAX_NODES) return;
      const kind = this.catalog.value;
      const node = {
        id: nodeId(), kind, x: Math.round(this.scroller.scrollLeft + 15 + (existing % 3) * 205),
        y: Math.round(this.scroller.scrollTop + 15 + Math.floor(existing / 3) * 155),
        inputs: (GRAPH_NODES[kind][2] ?? []).map(() => null),
      };
      if (kind === 'number') node.value = 0.5;
      if (kind === 'color') node.value = '#ffffff';
      this.graph.nodes.push(node);
      this.render();
      this.check();
      this.canvas.querySelector(`[data-node="${node.id}"] button`).focus();
    } else if (action === 'remove') {
      this.graph.nodes = this.graph.nodes.filter(({ id }) => id !== key);
      this.graph.nodes.forEach(node => { node.inputs = node.inputs.map(id => id === key ? null : id); });
      for (const [, output] of outputs) if (this.graph.outputs[output] === key) this.graph.outputs[output] = null;
      this.render();
      this.check();
      this.catalog.focus();
    } else if (action === 'maximize') {
      const maximized = this.element.classList.toggle('maximized');
      button.setAttribute('aria-pressed', String(maximized));
      button.textContent = maximized ? 'Restore' : 'Maximize';
    } else if (action === 'reset') {
      this.graph = { nodes: [], outputs: {} };
      this.render();
      this.check();
    } else if (action === 'apply') {
      this.apply(this.target, this.graph);
    } else if (action === 'cancel') this.cancel();
  }

  onInput({ target }) {
    const node = this.graph.nodes.find(({ id }) => id === target.closest('[data-node]')?.dataset.node);
    if (target.dataset.output) this.graph.outputs[target.dataset.output] = target.value || null;
    else if (target.dataset.input !== undefined) node.inputs[Number(target.dataset.input)] = target.value || null;
    else if (target.dataset.value !== undefined) node.value = node.kind === 'number' ? target.valueAsNumber : target.value;
    else return;
    this.paintWires();
    this.check();
  }

  check() {
    this.canvas.querySelectorAll('.invalid').forEach(node => node.classList.remove('invalid'));
    try {
      compileEnvironmentGraph(this.graph, this.target);
      const live = this.preview(this.target, this.graph);
      this.message.textContent = !this.graph.outputs.color && !this.graph.outputs.roughness
        ? 'Surface appearance inherited' : live ? 'Live preview' : 'Live preview requires WebGPU';
      this.applyButton.disabled = false;
    } catch (error) {
      this.message.textContent = error.message;
      this.applyButton.disabled = true;
      if (document.activeElement?.closest('[data-node]')) document.activeElement.closest('[data-node]').classList.add('invalid');
    }
  }

  startDrag(event) {
    const grip = event.target.closest('[data-grip]');
    if (!grip || event.button !== 0 || event.target.closest('button')) return;
    const card = grip.closest('[data-node]');
    const node = this.graph.nodes.find(({ id }) => id === card.dataset.node);
    if (!node) return;
    const start = { x: event.clientX - node.x, y: event.clientY - node.y };
    grip.setPointerCapture(event.pointerId);
    const move = (next) => {
      node.x = Math.max(0, Math.min(15000, Math.round(next.clientX - start.x)));
      node.y = Math.max(0, Math.min(15000, Math.round(next.clientY - start.y)));
      card.style.left = `${node.x}px`;
      card.style.top = `${node.y}px`;
      this.fitCanvas();
      this.paintWires();
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('lostpointercapture', () => grip.removeEventListener('pointermove', move), { once: true });
  }

  input(label, type, value, key, output = false) {
    const wrapper = document.createElement('label');
    wrapper.textContent = label;
    const select = document.createElement('select');
    select.dataset[output ? 'output' : 'input'] = key;
    select.add(new Option(output ? 'Inherited' : 'Connect…', ''));
    this.graph.nodes.forEach((node, index) => {
      const [name, kind] = GRAPH_NODES[node.kind];
      if (kind === type) select.add(new Option(`${name} ${index + 1}`, node.id));
    });
    select.value = value ?? '';
    wrapper.append(select);
    return wrapper;
  }

  render() {
    this.canvas.replaceChildren();
    this.wires = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.wires.setAttribute('aria-hidden', 'true');
    this.canvas.append(this.wires);
    for (const [index, node] of this.graph.nodes.entries()) {
      const [label, type, fields] = GRAPH_NODES[node.kind];
      const card = document.createElement('article');
      card.className = `environment-node ${type}`;
      card.dataset.node = node.id;
      card.style.left = `${node.x}px`;
      card.style.top = `${node.y}px`;
      card.innerHTML = '<header data-grip><strong></strong><button type="button" data-graph="remove">×</button></header>';
      card.querySelector('strong').textContent = `${label} ${index + 1}`;
      card.querySelector('button').setAttribute('aria-label', `Remove ${label} ${index + 1}`);
      if (node.kind === 'number' || node.kind === 'color') {
        const input = document.createElement('input');
        input.type = node.kind;
        input.step = 'any';
        input.dataset.value = '';
        input.value = node.value;
        input.setAttribute('aria-label', `Value for ${label} ${index + 1}`);
        card.append(input);
      }
      fields?.forEach((field, port) => card.append(this.input(field, graphInputType(node.kind, port), node.inputs[port], port)));
      this.canvas.append(card);
    }
    this.output = document.createElement('article');
    this.output.className = 'environment-node environment-output';
    this.output.innerHTML = '<header><strong>Surface output</strong></header>';
    outputs.forEach(([label, key, type]) => this.output.append(this.input(label, type, this.graph.outputs[key], key, true)));
    this.canvas.append(this.output);
    this.fitCanvas();
    this.paintWires();
    this.element.querySelector('[data-graph="add"]').disabled = !this.catalog.value || this.graph.nodes.length >= MAX_NODES;
  }

  fitCanvas() {
    const right = Math.max(250, ...this.graph.nodes.map(node => node.x + 205));
    this.output.style.left = `${right}px`;
    this.canvas.style.minWidth = `${right + 200}px`;
    this.canvas.style.minHeight = `${Math.max(180, ...this.graph.nodes.map(node => node.y + 165))}px`;
  }

  paintWires() {
    this.wires.replaceChildren();
    const origin = this.canvas.getBoundingClientRect();
    for (const input of this.canvas.querySelectorAll('select')) {
      if (!input.value) continue;
      const source = this.canvas.querySelector(`[data-node="${input.value}"]`);
      const start = source.firstElementChild.getBoundingClientRect();
      const end = input.getBoundingClientRect();
      const x = start.right - origin.left;
      const y = start.top + start.height / 2 - origin.top;
      const tx = end.left - origin.left;
      const ty = end.top + end.height / 2 - origin.top;
      const bend = Math.max(30, Math.abs(tx - x) * 0.45);
      const path = document.createElementNS(this.wires.namespaceURI, 'path');
      path.setAttribute('d', `M ${x} ${y} C ${x + bend} ${y} ${tx - bend} ${ty} ${tx} ${ty}`);
      path.setAttribute('class', source.classList.contains('color') ? 'color' : 'float');
      this.wires.append(path);
    }
  }
}
