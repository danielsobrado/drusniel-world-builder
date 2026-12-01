import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Background, Controls, Handle, Position, ReactFlow, useReactFlow, ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { prepareWorkshopTexture } from '../workshop/ProceduralWorkshopTextureUpload.js';
import {
  compileEnvironmentGraph, GRAPH_NODES, graphAllows, graphInputType, isTextureNode, MAX_NODES,
} from './EnvironmentLooks.js';
import {
  canConnectMaterialGraph, createBasaltGraph, MATERIAL_TEXTURES, OUTPUT_NODE, removeMaterialNodes, setMaterialConnection, SURFACE_PORTS,
} from './MaterialLabGraph.js';
import { MATERIAL_LAB_FIXTURES } from './MaterialLabPreview.js';
import './MaterialLab.css';

const emptyGraph = () => ({ nodes: [], outputs: {} });
const clampPosition = value => Math.round(Math.min(16000, Math.max(0, value)));
const fitGraphOptions = { padding: '7%' };

function ValueFields({ node, assets, change, label }) {
  if (node.kind === 'number') {
    return <input className="nodrag nopan" type="number" aria-label={label} step="any" value={node.value}
      onChange={event => change(event.target.value === '' ? '' : event.target.valueAsNumber)} />;
  }
  if (node.kind === 'color') {
    return <input className="nodrag nopan" type="color" aria-label={label} value={node.value}
      onChange={event => change(event.target.value)} />;
  }
  if (!isTextureNode(node.kind)) return null;
  const { value } = node;
  return <div className="material-lab-texture-fields nodrag nopan">
    <label>Image
      <select value={value.asset} onChange={event => change({ ...value, asset: event.target.value })}>
        {assets.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select>
    </label>
    <label>Tiling
      <input type="number" min="0.1" max="32" step="0.1" value={value.tiling}
        onChange={event => change({ ...value, tiling: event.target.value === '' ? '' : event.target.valueAsNumber })} />
    </label>
    {node.kind === 'textureChannel' && <label>Channel
      <select value={value.channel} onChange={event => change({ ...value, channel: event.target.value })}>
        {['r', 'g', 'b', 'a'].map(channel => <option key={channel} value={channel}>{channel.toUpperCase()}</option>)}
      </select>
    </label>}
  </div>;
}

function Port({ port, label, type, choices, value, onChange }) {
  return <label className="material-lab-port">
    <Handle id={port} position={Position.Left} type="target" className={`material-lab-handle ${type}`} />
    <span>{label}</span>
    <select className="nodrag nopan" aria-label={label} value={value ?? ''} onChange={event => onChange(event.target.value)}>
      <option value="">Inherit</option>
      {choices.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
    </select>
  </label>;
}

function GraphNode({ data }) {
  const { label, node, inputs, assets, change } = data;
  return <article className={`material-lab-node ${data.invalid ? 'invalid' : ''}`}>
    <header>{label}</header>
    {node && <Handle id="value" position={Position.Right} type="source" className={`material-lab-handle ${GRAPH_NODES[node.kind][1]}`} />}
    {node && <ValueFields node={node} assets={assets} change={change} label={`Value for ${label}`} />}
    {inputs.map(input => <Port key={input.port} {...input} />)}
  </article>;
}

const nodeTypes = { material: GraphNode };

function MaterialLab({ initial, target, name, config, renderer, maximized, canPreviewWorld, previewWorld, restoreWorld, onApply, onClose, onMaximize }) {
  const [graph, setGraph] = useState(() => initial ? structuredClone(initial) : emptyGraph());
  const [assets, setAssets] = useState(MATERIAL_TEXTURES);
  const [simple, setSimple] = useState(false);
  const [full, setFull] = useState(maximized);
  const [filter, setFilter] = useState('');
  const [kind, setKind] = useState('number');
  const [subject, setSubject] = useState('rock');
  const [light, setLight] = useState('studio');
  const [wetness, setWetness] = useState(0);
  const [compare, setCompare] = useState(false);
  const [world, setWorld] = useState(false);
  const [status, setStatus] = useState(null);
  const [importing, setImporting] = useState(false);
  const [importAs, setImportAs] = useState('albedo');
  const [importError, setImportError] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [selectedEdges, setSelectedEdges] = useState(new Set());
  const [outputPosition, setOutputPosition] = useState(null);
  const previewHost = useRef(null);
  const preview = useRef(null);
  const fileInput = useRef(null);
  const mounted = useRef(true);
  const lastWorldPreview = useRef(null);
  const fitNode = useRef(OUTPUT_NODE);
  const flow = useReactFlow();
  const Fixture = MATERIAL_LAB_FIXTURES[target];
  const hasFixture = Boolean(Fixture);
  const textured = graph.nodes.some(node => isTextureNode(node.kind));
  const outcome = useMemo(() => {
    try { return { program: compileEnvironmentGraph(graph, target, { textures: hasFixture }) }; }
    catch (error) { return { error: error.message }; }
  }, [graph, target, hasFixture]);
  const programKey = outcome.program && JSON.stringify(outcome.program);
  const catalog = Object.entries(GRAPH_NODES).filter(([id, [label]]) =>
    graphAllows(id, target, hasFixture) && label.toLowerCase().includes(filter.trim().toLowerCase()));
  const activeKind = catalog.some(([id]) => id === kind) ? kind : catalog[0]?.[0];

  useEffect(() => {
    mounted.current = true;
    if (!hasFixture) return () => { mounted.current = false; };
    const instance = new Fixture(previewHost.current, {
      config, worldRenderer: renderer, onStatus: setStatus,
    });
    preview.current = instance;
    return () => {
      mounted.current = false;
      preview.current = null;
      instance.dispose();
    };
  }, [config, renderer, Fixture, hasFixture]);

  useEffect(() => {
    if (programKey) preview.current?.request(JSON.parse(programKey), assets);
  }, [programKey, assets]);

  useEffect(() => {
    preview.current?.setView({ subject, wetness, compare });
  }, [subject, wetness, compare]);

  useEffect(() => { preview.current?.setLighting(light); }, [light]);

  function fitMeasuredGraph() {
    if (simple || !fitNode.current || !flow.getInternalNode(fitNode.current)?.measured?.height) return;
    if (flow.getNodes().some(({ id }) => !flow.getInternalNode(id)?.measured?.height)) return;
    fitNode.current = null;
    void flow.fitView(fitGraphOptions);
  }

  useEffect(fitMeasuredGraph, [flow, graph.nodes, simple]);

  useEffect(() => {
    if (!world || textured) {
      if (lastWorldPreview.current) restoreWorld();
      lastWorldPreview.current = null;
    } else if (programKey && lastWorldPreview.current !== programKey) {
      previewWorld(target, graph);
      lastWorldPreview.current = programKey;
    }
  }, [world, programKey, textured, target, graph, previewWorld, restoreWorld]);

  function updateValue(id, value) {
    setGraph(previous => ({ ...previous, nodes: previous.nodes.map(node => node.id === id ? { ...node, value } : node) }));
  }

  function connect(graph, source, targetId, port) {
    if (source && !canConnectMaterialGraph(graph, source, targetId, port)) return graph;
    return setMaterialConnection(graph, targetId, port, source || null);
  }

  const labels = new Map(graph.nodes.map((node, index) => [node.id, `${GRAPH_NODES[node.kind][0]} ${index + 1}`]));
  function port(targetId, id, label, type, value) {
    return {
      port: id, label, type, value,
      choices: graph.nodes.filter(({ id: from }) => canConnectMaterialGraph(graph, from, targetId, id))
        .map(({ id }) => ({ id, label: labels.get(id) })),
      onChange: source => setGraph(previous => connect(previous, source, targetId, id)),
    };
  }

  const flowNodes = graph.nodes.map(node => ({
    id: node.id, type: 'material', position: { x: node.x, y: node.y }, selected: selected.has(node.id),
    data: {
      label: labels.get(node.id), node, assets, change: value => updateValue(node.id, value),
      invalid: Boolean(outcome.error && selected.has(node.id)),
      inputs: (GRAPH_NODES[node.kind][2] ?? []).map((label, index) =>
        port(node.id, String(index), label, graphInputType(node.kind, index), node.inputs[index])),
    },
  }));
  flowNodes.push({
    id: OUTPUT_NODE, type: 'material', deletable: false,
    position: outputPosition ?? { x: Math.max(235, ...graph.nodes.map(({ x }) => x + 210)), y: 100 },
    data: {
      label: 'Surface output',
      inputs: Object.entries(SURFACE_PORTS).map(([id, [label, type]]) => port(OUTPUT_NODE, id, label, type, graph.outputs[id])),
    },
  });
  const edge = (source, target, targetHandle) => {
    const id = `${target}:${targetHandle}`;
    return { id, source, target, targetHandle, sourceHandle: 'value', selected: selectedEdges.has(id),
      className: GRAPH_NODES[graph.nodes.find(node => node.id === source).kind][1] };
  };
  const flowEdges = [
    ...graph.nodes.flatMap(node => node.inputs.flatMap((source, index) => source ? [edge(source, node.id, String(index))] : [])),
    ...Object.entries(graph.outputs).flatMap(([port, source]) => source ? [edge(source, OUTPUT_NODE, port)] : []),
  ];

  function changeNodes(changes) {
    if (changes.toArray().some(change => change.type === 'dimensions')) fitMeasuredGraph();
    const removed = new Set();
    const moved = new Map();
    for (const change of changes) {
      if (change.type === 'select') setSelected(previous => {
        const selection = new Set(previous);
        if (change.selected) selection.add(change.id);
        else selection.delete(change.id);
        return selection;
      });
      if (change.type === 'remove' && change.id !== OUTPUT_NODE) removed.add(change.id);
      if (change.type === 'position' && change.position) {
        const point = { x: clampPosition(change.position.x), y: clampPosition(change.position.y) };
        if (change.id === OUTPUT_NODE) setOutputPosition(point);
        else moved.set(change.id, point);
      }
    }
    if (removed.size || moved.size) setGraph(previous => {
      const remaining = removed.size ? removeMaterialNodes(previous, removed) : previous;
      return { ...remaining, nodes: remaining.nodes.map(node => moved.has(node.id) ? { ...node, ...moved.get(node.id) } : node) };
    });
  }

  function changeEdges(changes) {
    for (const change of changes) {
      if (change.type === 'select') setSelectedEdges(previous => {
        const selection = new Set(previous);
        if (change.selected) selection.add(change.id);
        else selection.delete(change.id);
        return selection;
      });
      if (change.type === 'remove') {
        const match = flowEdges.find(item => item.id === change.id);
        if (match) setGraph(previous => setMaterialConnection(previous, match.target, match.targetHandle, null));
      }
    }
  }

  function addNode() {
    if (!activeKind || graph.nodes.length >= MAX_NODES) return;
    const offset = graph.nodes.length;
    const value = activeKind === 'number' ? 0.5 : activeKind === 'color' ? '#ffffff'
      : isTextureNode(activeKind) ? { asset: activeKind === 'textureColor' ? 'basalt-color' : 'basalt-roughness', tiling: 1, channel: 'r' } : undefined;
    const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), number => number.toString(16).padStart(8, '0')).join('');
    fitNode.current = id;
    setGraph(previous => ({ ...previous, nodes: [...previous.nodes, {
      id, kind: activeKind, x: 15 + (offset % 2) * 205, y: 15 + Math.floor(offset / 2) * 145,
      value, inputs: (GRAPH_NODES[activeKind][2] ?? []).map(() => null),
    }] }));
    setSelected(new Set([id]));
  }

  async function importTexture(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (assets.length >= MATERIAL_TEXTURES.length + 8) { setImportError('This session holds up to eight imported images.'); return; }
    setImportError('');
    setImporting(true);
    try {
      const image = await prepareWorkshopTexture(file, importAs);
      if (!mounted.current) return;
      const id = `import-${assets.length}`;
      setAssets(previous => [...previous, { id, label: image.name, url: image.dataUrl }]);
    } catch (error) { if (mounted.current) setImportError(error.message); }
    finally { if (mounted.current) setImporting(false); }
  }

  const setDemo = () => {
    const example = createBasaltGraph();
    fitNode.current = example.nodes.at(-1).id;
    setOutputPosition(null);
    setGraph(example);
    setWorld(false);
    setSimple(false);
  };
  function toggleWorld(checked) {
    setWorld(checked);
    if (checked && full) {
      setFull(false);
      onMaximize(false);
    }
  }
  const message = outcome.error ?? status?.error ?? importError;
  return <>
    <header className="material-lab-toolbar">
      <strong>Material Lab <small>{name} / {target}</small></strong>
      <button type="button" aria-pressed={simple} onClick={() => setSimple(!simple)}>{simple ? 'Show graph' : 'Parameters'}</button>
      {hasFixture && <button type="button" onClick={setDemo}>Load basalt demo</button>}
      <button type="button" aria-pressed={full} onClick={() => { setFull(!full); onMaximize(!full); }}>{full ? 'Restore' : 'Maximize'}</button>
      <button type="button" onClick={() => { setOutputPosition(null); setGraph(emptyGraph()); }}>Inherit</button>
      <button type="button" onClick={onClose}>Cancel</button>
      <button type="button" className="environment-primary" disabled={textured || Boolean(outcome.error)}
        onClick={() => onApply(target, graph)}>Apply to world</button>
    </header>
    <div className="material-lab-main">
      <div className="material-lab-graph">
        <div className="material-lab-node-tools" hidden={simple}>
          <input type="search" placeholder="Find node…" aria-label="Find a node" value={filter} onChange={event => setFilter(event.target.value)} />
          <select value={activeKind ?? ''} aria-label="Node to add" onChange={event => setKind(event.target.value)}>
            {catalog.map(([id, [label]]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <button type="button" onClick={addNode} disabled={!activeKind || graph.nodes.length >= MAX_NODES}>Add node</button>
        </div>
        <div className="material-lab-flow" hidden={simple}>
          <ReactFlow nodes={flowNodes} edges={flowEdges} nodeTypes={nodeTypes} onNodesChange={changeNodes} onEdgesChange={changeEdges}
            fitView fitViewOptions={fitGraphOptions} minZoom={0.25} maxZoom={2.5} nodeExtent={[[0, 0], [16000, 16000]]}
            onConnect={({ source, target: node, targetHandle }) => setGraph(previous => connect(previous, source, node, targetHandle))}
            isValidConnection={({ source, target: node, targetHandle }) => canConnectMaterialGraph(graph, source, node, targetHandle)}>
            <Background gap={18} size={1} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
        {simple && <div className="material-lab-parameters">
          {graph.nodes.filter(node => node.value !== undefined).map(node => <div key={node.id}>
            <strong>{labels.get(node.id)}</strong>
            <ValueFields node={node} assets={assets} change={value => updateValue(node.id, value)} label={`Value for ${labels.get(node.id)}`} />
          </div>)}
          {!graph.nodes.some(node => node.value !== undefined) && <p>Add a Number, Color, or Texture node to edit its parameters here.</p>}
        </div>}
      </div>
      <aside className="material-lab-preview">
        {hasFixture ? <>
          <div ref={previewHost} className="material-lab-render" />
          <div className="material-lab-preview-controls">
            <select aria-label="Preview object" value={subject} onChange={event => setSubject(event.target.value)}>
              <option value="rock">Rock</option><option value="sphere">Sphere</option>
            </select>
            <select aria-label="Lighting" value={light} onChange={event => setLight(event.target.value)}>
              <option value="studio">Studio</option><option value="sun">Sun</option><option value="night">Night</option>
            </select>
            <button type="button" aria-pressed={compare} onClick={() => setCompare(!compare)}>{compare ? 'Showing baseline' : 'Compare baseline'}</button>
            <label className="material-lab-wetness">Wetness <input type="range" min="0" max="1" step="0.01" value={wetness}
              onChange={event => setWetness(event.target.valueAsNumber)} /></label>
            <select aria-label="Import texture as" value={importAs} onChange={event => setImportAs(event.target.value)}>
              <option value="albedo">Color map</option><option value="orm">Data map</option>
            </select>
            <button type="button" disabled={importing} onClick={() => fileInput.current?.click()}>{importing ? 'Importing…' : 'Import texture'}</button>
            <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={importTexture} />
          </div>
        </> : canPreviewWorld && <p>Preview this terrain graph in the world viewport.</p>}
        <label className="material-lab-world-preview"><input type="checkbox" checked={world && !textured} disabled={textured || !canPreviewWorld}
          onChange={event => toggleWorld(event.target.checked)} /> Preview in world</label>
        {textured && <p>Texture graphs are available in the material preview. World assignment uses texture-free graphs.</p>}
        {!canPreviewWorld && <p>World preview requires WebGPU.</p>}
      </aside>
    </div>
    <p className="material-lab-status" role="status" data-error={Boolean(message)}>
      {message || (status?.compileMs != null ? `Shader compiled in ${Math.round(status.compileMs)} ms · ${status.textures} texture samples`
        : status?.cached ? `Preview updated · ${status.textures} texture samples`
          : hasFixture ? 'Preparing material preview…' : '')}
    </p>
  </>;
}

export function mountMaterialLab(host, props) {
  const root = createRoot(host);
  root.render(<ReactFlowProvider><MaterialLab {...props} /></ReactFlowProvider>);
  return () => root.unmount();
}
