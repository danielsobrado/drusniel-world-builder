import React, { useRef, useState } from 'react';
import { GRAPH_NODES, MAX_GRAPH_TEXTURES, MAX_NODES } from './EnvironmentLooks.js';
import { serializeMaterialGraph } from './MaterialLabGraph.js';

const opNames = Object.keys(GRAPH_NODES);

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export function MaterialLabDeveloperPanel({
  graph, target, outcome, status, debugMode, onDebugModeChange, onImportGraphText,
}) {
  const [importText, setImportText] = useState('');
  const [feedback, setFeedback] = useState('');
  const jsonFileRef = useRef(null);

  function copyJson() {
    const json = serializeMaterialGraph(graph, { target });
    navigator.clipboard?.writeText(json).then(
      () => setFeedback('Copied shader graph JSON to clipboard.'),
      () => setFeedback('Could not copy to clipboard.'),
    );
  }

  function downloadJson() {
    const json = serializeMaterialGraph(graph, { target });
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `drusniel-material-${target}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setFeedback('Downloaded shader graph JSON.');
  }

  function handleApplyImport() {
    if (!importText.trim()) return;
    try {
      onImportGraphText(importText);
      setImportText('');
      setFeedback('Imported shader graph.');
    } catch (error) {
      setFeedback(error.message);
    }
  }

  async function handleFileImport(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      onImportGraphText(text);
      setFeedback(`Loaded ${file.name}.`);
    } catch (error) {
      setFeedback(error.message);
    }
  }

  const program = outcome.program;

  return <div className="material-lab-subpanel material-lab-dev">
    <div className="material-lab-dev-metrics">
      <div><span>Backend</span><strong>{status?.backend ?? '—'}</strong></div>
      <div><span>Compile</span><strong>{status?.compileMs != null ? `${Math.round(status.compileMs)} ms` : status?.cached ? 'Cached' : '—'}</strong></div>
      <div><span>Instructions</span><strong>{program ? `${program.instructions.length} / ${MAX_NODES}` : 'Invalid'}</strong></div>
      <div><span>Textures</span><strong>{status?.textures ?? 0} / {MAX_GRAPH_TEXTURES}</strong></div>
      <div><span>Est. GPU Tex</span><strong>{formatBytes(status?.estimatedBytes)}</strong></div>
    </div>

    <div className="material-lab-subbar">
      <label>Debug channel
        <select aria-label="Debug visualization" value={debugMode} onChange={event => onDebugModeChange(event.target.value)}>
          <option value="pbr">Final PBR</option>
          <option value="albedo">Base Color</option>
          <option value="roughness">Roughness</option>
          <option value="normal">Normals (View)</option>
        </select>
      </label>
      <button type="button" onClick={copyJson}>Copy JSON</button>
      <button type="button" onClick={downloadJson}>Export .json</button>
      <button type="button" onClick={() => jsonFileRef.current?.click()}>Import .json</button>
      <input ref={jsonFileRef} type="file" accept="application/json,.json" hidden onChange={handleFileImport} />
    </div>

    {feedback && <p className="material-lab-dev-feedback">{feedback}</p>}

    <div className="material-lab-dev-section">
      <strong>Compiled TSL Register Program</strong>
      <pre className="material-lab-code">
        {program
          ? [
            ...program.instructions.map((inst, index) => {
              const name = opNames[inst.op] ?? `op_${inst.op}`;
              const args = inst.args.length ? `(${inst.args.map(r => `r${r}`).join(', ')})` : '';
              const val = inst.value !== undefined ? ` ${JSON.stringify(inst.value)}` : '';
              return `r${index} = ${name}${args}${val}`;
            }),
            `out.color     = ${program.outputs[0] >= 0 ? `r${program.outputs[0]}` : 'inherit'}`,
            `out.roughness = ${program.outputs[1] >= 0 ? `r${program.outputs[1]}` : 'inherit'}`,
            `out.normal    = ${program.normalOutput >= 0 ? `r${program.normalOutput}` : 'inherit'}`,
            `out.metalness = ${program.metalnessOutput >= 0 ? `r${program.metalnessOutput}` : 'inherit'}`,
          ].join('\n')
          : `// Compile error: ${outcome.error}`}
      </pre>
    </div>

    <div className="material-lab-dev-section">
      <strong>Paste Shader Graph JSON</strong>
      <textarea
        rows={3}
        placeholder='Paste exported "drusniel-material-graph" JSON here…'
        value={importText}
        onChange={event => setImportText(event.target.value)}
      />
      <button type="button" disabled={!importText.trim()} onClick={handleApplyImport}>Load pasted JSON</button>
    </div>
  </div>;
}
