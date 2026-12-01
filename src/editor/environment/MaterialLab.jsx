import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Background, Controls, Handle, Position, ReactFlow, useReactFlow, ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { prepareWorkshopTexture } from '../workshop/ProceduralWorkshopTextureUpload.js';
import {
  compileEnvironmentGraph, GRAPH_NODES, graphAllows, graphInputType, isTextureNode, MAX_NODES,
} from './EnvironmentLooks.js';
import {
  canConnectMaterialGraph, createBasaltGraph, isLabOnlyGraph, MATERIAL_LAB_PRESETS, MATERIAL_TEXTURES,
  OUTPUT_NODE, parseMaterialGraph, removeMaterialNodes, setMaterialConnection, surfacePortsFor,
} from './MaterialLabGraph.js';
import { inferTextureImportKind, roleForImportKind } from './MaterialLabTextures.js';
import { MATERIAL_LAB_FIXTURES } from './MaterialLabPreview.js';
import { MaterialLabAssetBrowser } from './MaterialLabAssetBrowser.jsx';
import { MaterialLabDeveloperPanel } from './MaterialLabDeveloperPanel.jsx';
import { MaterialLabExperiments } from './MaterialLabExperiments.jsx';
import './MaterialLab.css';

const emptyGraph = () => ({ nodes: [], outputs: {} });
const clampPosition = value => Math.round(Math.min(16000, Math.max(0, value)));
const fitGraphOptions = { padding: '7%' };
const MAX_SESSION_IMPORTS = 16;

function defaultNodeValue(kind, assetId = null) {
  if (kind === 'number') return 0.5;
  if (kind === 'color') return '#ffffff';
  if (kind === 'textureColor') return { asset: assetId ?? 'basalt-color', tiling: 1, projection: 'planar' };
  if (kind === 'textureChannel') return { asset: assetId ?? 'basalt-roughness', tiling: 1, channel: 'r', projection: 'planar' };
  if (kind === 'textureNormal') return { asset: assetId ?? 'basalt-normal', tiling: 1, strength: 1, projection: 'planar' };
  return undefined;
}

function GroupedAssetOptions({ assets }) {
  const groups = new Map();
  for (const asset of assets) {
    const cat = asset.category ?? 'Imported';
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(asset);
  }
  return Array.from(groups.entries()).map(([cat, list]) => (
    <optgroup key={cat} label={cat}>
      {list.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
    </optgroup>
  ));
}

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
        <GroupedAssetOptions assets={assets} />
      </select>
    </label>
    <label>Tiling
      <input type="number" min="0.1" max="32" step="0.1" value={value.tiling}
        onChange={event => change({ ...value, tiling: event.target.value === '' ? '' : event.target.valueAsNumber })} />
    </label>
    <label>Mapping
      <select value={value.projection ?? 'planar'} onChange={event => change({ ...value, projection: event.target.value })}>
        <option value="planar">Planar XZ</option>
        <option value="triplanar">Triplanar</option>
      </select>
    </label>
    {node.kind === 'textureChannel' && <label>Channel
      <select value={value.channel} onChange={event => change({ ...value, channel: event.target.value })}>
        {['r', 'g', 'b', 'a'].map(channel => <option key={channel} value={channel}>{channel.toUpperCase()}</option>)}
      </select>
    </label>}
    {node.kind === 'textureNormal' && <label>Strength
      <input type="number" min="0" max="3" step="0.1" value={value.strength ?? 1}
        onChange={event => change({ ...value, strength: event.target.value === '' ? '' : event.target.valueAsNumber })} />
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
  const { label, node, inputs, assets, change, error } = data;
  return <article className={`material-lab-node ${data.invalid ? 'invalid' : ''}`}>
    <header>{label}</header>
    {node && <Handle id="value" position={Position.Right} type="source" className={`material-lab-handle ${GRAPH_NODES[node.kind][1]}`} />}
    {node && <ValueFields node={node} assets={assets} change={change} label={`Value for ${label}`} />}
    {inputs.map(input => <Port key={input.port} {...input} />)}
    {error && <p className="material-lab-node-error" role="alert">{error}</p>}
  </article>;
}

const nodeTypes = { material: GraphNode };

function MaterialLab({ initial, target, name, config, renderer, maximized, canPreviewWorld, previewWorld, restoreWorld, onApply, onClose, onMaximize }) {
  const [graph, setGraph] = useState(() => initial ? structuredClone(initial) : emptyGraph());
  const [assets, setAssets] = useState(() => [...MATERIAL_TEXTURES]);
  const [mode, setMode] = useState('graph');
  const [full, setFull] = useState(maximized);
  const [filter, setFilter] = useState('');
  const [kind, setKind] = useState('number');
  const [subject, setSubject] = useState(target === 'terrain' ? 'terrain' : 'rock');
  const [light, setLight] = useState('studio');
  const [wetness, setWetness] = useState(0);
  const [debugMode, setDebugMode] = useState('pbr');
  const [compare, setCompare] = useState(false);
  const [world, setWorld] = useState(false);
  const [status, setStatus] = useState(null);
  const [importing, setImporting] = useState(false);
  const [importMode, setImportMode] = useState('auto');
  const [importError, setImportError] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [selectedEdges, setSelectedEdges] = useState(new Set());
  const [outputPosition, setOutputPosition] = useState(null);
  const [experiments, setExperiments] = useState([]);
  const [compareExpId, setCompareExpId] = useState(null);
  const previewHost = useRef(null);
  const preview = useRef(null);
  const fileInput = useRef(null);
  const mounted = useRef(true);
  const lastWorldPreview = useRef(null);
  const fitNode = useRef(OUTPUT_NODE);
  const flow = useReactFlow();
  const Fixture = MATERIAL_LAB_FIXTURES[target];
  const hasFixture = Boolean(Fixture);
  const labOnly = isLabOnlyGraph(graph);
  const activeExp = useMemo(() => experiments.find(exp => exp.id === compareExpId) ?? null, [experiments, compareExpId]);
  const previewGraph = activeExp ? activeExp.graph : graph;

  const outcome = useMemo(() => {
    try { return { program: compileEnvironmentGraph(graph, target, { textures: hasFixture }) }; }
    catch (error) { return { error: error.message, errorNodeId: error.nodeId ?? null }; }
  }, [graph, target, hasFixture]);

  const previewOutcome = useMemo(() => {
    if (!activeExp) return outcome;
    try { return { program: compileEnvironmentGraph(previewGraph, target, { textures: hasFixture }) }; }
    catch (error) { return { error: error.message }; }
  }, [activeExp, outcome, previewGraph, target, hasFixture]);

  const programKey = outcome.program && JSON.stringify(outcome.program);
  const previewProgramKey = previewOutcome.program && JSON.stringify(previewOutcome.program);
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
    if (previewProgramKey) preview.current?.request(JSON.parse(previewProgramKey), assets);
  }, [previewProgramKey, assets]);

  useEffect(() => {
    preview.current?.setView({ subject, wetness, compare, debugMode });
  }, [subject, wetness, compare, debugMode]);

  useEffect(() => { preview.current?.setLighting(light); }, [light]);

  function fitMeasuredGraph() {
    if (mode !== 'graph' || !fitNode.current || !flow.getInternalNode(fitNode.current)?.measured?.height) return;
    if (flow.getNodes().some(({ id }) => !flow.getInternalNode(id)?.measured?.height)) return;
    fitNode.current = null;
    void flow.fitView(fitGraphOptions);
  }

  useEffect(fitMeasuredGraph, [flow, graph.nodes, mode]);

  useEffect(() => {
    if (!world || labOnly) {
      if (lastWorldPreview.current) restoreWorld();
      lastWorldPreview.current = null;
    } else if (programKey && lastWorldPreview.current !== programKey) {
      previewWorld(target, graph);
      lastWorldPreview.current = programKey;
    }
  }, [world, programKey, labOnly, target, graph, previewWorld, restoreWorld]);

  function updateValue(id, value) {
    setGraph(previous => ({ ...previous, nodes: previous.nodes.map(node => node.id === id ? { ...node, value } : node) }));
  }

  function connect(current, source, targetId, portId) {
    if (source && !canConnectMaterialGraph(current, source, targetId, portId)) return current;
    return setMaterialConnection(current, targetId, portId, source || null);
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

  const activePorts = surfacePortsFor(hasFixture);
  const flowNodes = graph.nodes.map(node => {
    const isErrorNode = Boolean(outcome.error && (outcome.errorNodeId ? outcome.errorNodeId === node.id : selected.has(node.id)));
    return {
      id: node.id, type: 'material', position: { x: node.x, y: node.y }, selected: selected.has(node.id),
      data: {
        label: labels.get(node.id), node, assets, change: value => updateValue(node.id, value),
        invalid: isErrorNode,
        error: outcome.errorNodeId === node.id ? outcome.error : null,
        inputs: (GRAPH_NODES[node.kind][2] ?? []).map((label, index) =>
          port(node.id, String(index), label, graphInputType(node.kind, index), node.inputs[index])),
      },
    };
  });
  flowNodes.push({
    id: OUTPUT_NODE, type: 'material', deletable: false,
    position: outputPosition ?? { x: Math.max(235, ...graph.nodes.map(({ x }) => x + 210)), y: 100 },
    data: {
      label: 'Surface output',
      inputs: Object.entries(activePorts).map(([id, [label, type]]) => port(OUTPUT_NODE, id, label, type, graph.outputs[id])),
    },
  });
  const edge = (source, targetId, targetHandle) => {
    const id = `${targetId}:${targetHandle}`;
    const sourceNode = graph.nodes.find(node => node.id === source);
    return { id, source, target: targetId, targetHandle, sourceHandle: 'value', selected: selectedEdges.has(id),
      className: sourceNode ? GRAPH_NODES[sourceNode.kind][1] : '' };
  };
  const flowEdges = [
    ...graph.nodes.flatMap(node => node.inputs.flatMap((source, index) => source ? [edge(source, node.id, String(index))] : [])),
    ...Object.entries(graph.outputs).flatMap(([portKey, source]) => source && activePorts[portKey] ? [edge(source, OUTPUT_NODE, portKey)] : []),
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

  function addNodeOfKind(nodeKind, assetId = null) {
    if (!nodeKind || graph.nodes.length >= MAX_NODES) return;
    const offset = graph.nodes.length;
    const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), number => number.toString(16).padStart(8, '0')).join('');
    fitNode.current = id;
    setGraph(previous => ({ ...previous, nodes: [...previous.nodes, {
      id, kind: nodeKind, x: 15 + (offset % 2) * 205, y: 15 + Math.floor(offset / 2) * 145,
      value: defaultNodeValue(nodeKind, assetId), inputs: (GRAPH_NODES[nodeKind][2] ?? []).map(() => null),
    }] }));
    setSelected(new Set([id]));
    setMode('graph');
  }

  async function importTextures(event) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!files.length) return;
    const importedCount = assets.length - MATERIAL_TEXTURES.length;
    if (importedCount + files.length > MAX_SESSION_IMPORTS) {
      setImportError(`This session holds up to ${MAX_SESSION_IMPORTS} imported images.`);
      return;
    }
    setImportError('');
    setImporting(true);
    try {
      const added = [];
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        const uploadKind = importMode === 'auto' ? inferTextureImportKind(file.name, 'albedo') : importMode;
        const image = await prepareWorkshopTexture(file, uploadKind);
        if (!mounted.current) return;
        const id = `import-${assets.length + i}`;
        added.push({
          id,
          label: `${image.name} (${uploadKind})`,
          url: image.dataUrl,
          category: 'Imported',
          role: roleForImportKind(uploadKind),
        });
      }
      setAssets(previous => [...previous, ...added]);
    } catch (error) { if (mounted.current) setImportError(error.message); }
    finally { if (mounted.current) setImporting(false); }
  }

  function loadGraphPreset(nextGraph) {
    fitNode.current = nextGraph.nodes.at(-1)?.id ?? OUTPUT_NODE;
    setOutputPosition(null);
    setCompareExpId(null);
    setGraph(nextGraph);
    setWorld(false);
    setMode('graph');
  }

  const setDemo = () => loadGraphPreset(createBasaltGraph());

  function handlePresetSelect(presetId) {
    const preset = MATERIAL_LAB_PRESETS.find(item => item.id === presetId);
    if (preset) loadGraphPreset(preset.create());
  }

  function captureExperiment(label) {
    const id = `exp-${Date.now()}-${experiments.length}`;
    const thumbnail = preview.current?.captureThumbnail() ?? null;
    setExperiments(prev => [{
      id,
      label,
      graph: structuredClone(graph),
      subject,
      light,
      wetness,
      thumbnail,
      compileMs: status?.compileMs ?? null,
      textures: status?.textures ?? 0,
    }, ...prev]);
  }

  function restoreExperiment(exp) {
    setCompareExpId(null);
    setSubject(exp.subject);
    setLight(exp.light);
    setWetness(exp.wetness);
    loadGraphPreset(structuredClone(exp.graph));
  }

  function importGraphJson(text) {
    const parsed = parseMaterialGraph(text, target, { textures: hasFixture });
    loadGraphPreset(parsed);
  }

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
      <div className="material-lab-modes" role="tablist" aria-label="Lab mode">
        {[
          ['graph', 'Graph'],
          ['parameters', 'Parameters'],
          ['assets', 'CC0 Assets'],
          ['experiments', `Experiments${experiments.length ? ` (${experiments.length})` : ''}`],
          ['developer', 'Developer'],
        ].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={mode === id} aria-pressed={mode === id}
            onClick={() => setMode(id)}>{label}</button>
        ))}
      </div>
      {hasFixture && <>
        <button type="button" onClick={setDemo}>Load basalt demo</button>
        <select aria-label="Load shader preset" value="" onChange={event => handlePresetSelect(event.target.value)}>
          <option value="" disabled>Presets…</option>
          {MATERIAL_LAB_PRESETS.map(preset => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
        </select>
      </>}
      <button type="button" aria-pressed={full} onClick={() => { setFull(!full); onMaximize(!full); }}>{full ? 'Restore' : 'Maximize'}</button>
      <button type="button" onClick={() => { setOutputPosition(null); setCompareExpId(null); setGraph(emptyGraph()); }}>Inherit</button>
      <button type="button" onClick={onClose}>Cancel</button>
      <button type="button" className="environment-primary" disabled={labOnly || Boolean(outcome.error)}
        onClick={() => onApply(target, graph)}>Apply to world</button>
    </header>
    <div className="material-lab-main">
      <div className="material-lab-graph">
        <div className="material-lab-node-tools" hidden={mode !== 'graph'}>
          <input type="search" placeholder="Find node…" aria-label="Find a node" value={filter} onChange={event => setFilter(event.target.value)} />
          <select value={activeKind ?? ''} aria-label="Node to add" onChange={event => setKind(event.target.value)}>
            {catalog.map(([id, [label]]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <button type="button" onClick={() => addNodeOfKind(activeKind)} disabled={!activeKind || graph.nodes.length >= MAX_NODES}>Add node</button>
        </div>
        <div className="material-lab-flow" hidden={mode !== 'graph'}>
          <ReactFlow nodes={flowNodes} edges={flowEdges} nodeTypes={nodeTypes} onNodesChange={changeNodes} onEdgesChange={changeEdges}
            fitView fitViewOptions={fitGraphOptions} minZoom={0.25} maxZoom={2.5} nodeExtent={[[0, 0], [16000, 16000]]}
            onConnect={({ source, target: node, targetHandle }) => setGraph(previous => connect(previous, source, node, targetHandle))}
            isValidConnection={({ source, target: node, targetHandle }) => canConnectMaterialGraph(graph, source, node, targetHandle)}>
            <Background gap={18} size={1} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
        {mode === 'parameters' && <div className="material-lab-parameters">
          {graph.nodes.filter(node => node.value !== undefined).map(node => <div key={node.id}>
            <strong>{labels.get(node.id)}</strong>
            <ValueFields node={node} assets={assets} change={value => updateValue(node.id, value)} label={`Value for ${labels.get(node.id)}`} />
          </div>)}
          {!graph.nodes.some(node => node.value !== undefined) && <p>Add a Number, Color, or Texture node to edit its parameters here.</p>}
        </div>}
        {mode === 'assets' && <MaterialLabAssetBrowser
          assets={assets}
          canAddNode={hasFixture && graph.nodes.length < MAX_NODES}
          importing={importing}
          importMode={importMode}
          onImportModeChange={setImportMode}
          onTriggerImport={() => fileInput.current?.click()}
          onAddTextureNode={(nodeKind, assetId) => addNodeOfKind(nodeKind, assetId)}
        />}
        {mode === 'experiments' && <MaterialLabExperiments
          experiments={experiments}
          activeCompareId={compareExpId}
          onCapture={captureExperiment}
          onRestore={restoreExperiment}
          onToggleCompare={id => setCompareExpId(prev => prev === id ? null : id)}
          onDelete={id => {
            setExperiments(prev => prev.filter(exp => exp.id !== id));
            if (compareExpId === id) setCompareExpId(null);
          }}
        />}
        {mode === 'developer' && <MaterialLabDeveloperPanel
          graph={graph}
          target={target}
          outcome={outcome}
          status={status}
          debugMode={debugMode}
          onDebugModeChange={setDebugMode}
          onImportGraphText={importGraphJson}
        />}
      </div>
      <aside className="material-lab-preview">
        {hasFixture ? <>
          <div ref={previewHost} className="material-lab-render" title="Drag to orbit · double-click to reset view" />
          <div className="material-lab-preview-controls">
            <select aria-label="Preview object" value={subject} onChange={event => setSubject(event.target.value)}>
              <option value="rock">Rock</option>
              <option value="sphere">Sphere</option>
              <option value="terrain">Terrain patch</option>
            </select>
            <select aria-label="Lighting" value={light} onChange={event => setLight(event.target.value)}>
              <option value="studio">Studio</option>
              <option value="sun">Sun</option>
              <option value="night">Night</option>
            </select>
            <select aria-label="View channel" value={debugMode} onChange={event => setDebugMode(event.target.value)}>
              <option value="pbr">PBR</option>
              <option value="albedo">Base Color</option>
              <option value="roughness">Roughness</option>
              <option value="normal">Normals</option>
            </select>
            <button type="button" aria-pressed={compare} onClick={() => setCompare(!compare)}>
              {compare ? 'Showing baseline' : 'Compare baseline'}
            </button>
            <label className="material-lab-wetness">Wetness <input type="range" min="0" max="1" step="0.01" value={wetness}
              onChange={event => setWetness(event.target.valueAsNumber)} /></label>
            <button type="button" disabled={importing} onClick={() => fileInput.current?.click()}>
              {importing ? 'Importing…' : 'Import texture'}
            </button>
            <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={importTextures} />
          </div>
          {activeExp && <p className="material-lab-compare-banner">
            Comparing snapshot: <strong>{activeExp.label}</strong>{' '}
            <button type="button" onClick={() => setCompareExpId(null)}>Return to draft</button>
          </p>}
        </> : canPreviewWorld && <p>Preview this terrain graph in the world viewport.</p>}
        <label className="material-lab-world-preview"><input type="checkbox" checked={world && !labOnly} disabled={labOnly || !canPreviewWorld}
          onChange={event => toggleWorld(event.target.checked)} /> Preview in world</label>
        {labOnly && <p>Texture, normal, and metalness graphs run in the lab preview. World assignment uses texture-free graphs.</p>}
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
