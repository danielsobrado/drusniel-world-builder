import React, { useState } from 'react';

export function MaterialLabExperiments({
  experiments, activeCompareId, onCapture, onRestore, onToggleCompare, onDelete,
}) {
  const [label, setLabel] = useState('');

  function capture() {
    onCapture(label.trim() || `Variant ${String.fromCharCode(65 + (experiments.length % 26))}`);
    setLabel('');
  }

  return <div className="material-lab-subpanel">
    <div className="material-lab-subbar">
      <input
        type="text"
        placeholder="Snapshot name (e.g. Wet Basalt A)…"
        aria-label="Experiment name"
        value={label}
        onChange={event => setLabel(event.target.value)}
      />
      <button type="button" onClick={capture}>Capture snapshot</button>
    </div>
    <div className="material-lab-experiments-grid">
      {experiments.map(exp => {
        const comparing = activeCompareId === exp.id;
        return <div key={exp.id} className={`material-lab-experiment-card ${comparing ? 'active' : ''}`}>
          {exp.thumbnail
            ? <img src={exp.thumbnail} alt={exp.label} />
            : <div className="material-lab-experiment-placeholder">No preview</div>}
          <div className="material-lab-experiment-info">
            <strong>{exp.label}</strong>
            <small>{exp.subject} · {exp.light} · wet {Math.round(exp.wetness * 100)}%</small>
            {exp.compileMs != null && <small>{Math.round(exp.compileMs)} ms · {exp.textures} tex</small>}
          </div>
          <div className="material-lab-experiment-actions">
            <button type="button" onClick={() => onRestore(exp)}>Restore</button>
            <button type="button" aria-pressed={comparing} onClick={() => onToggleCompare(exp.id)}>
              {comparing ? 'Stop A/B' : 'A/B'}
            </button>
            <button type="button" onClick={() => onDelete(exp.id)} title="Delete snapshot">×</button>
          </div>
        </div>;
      })}
      {experiments.length === 0 && <p className="material-lab-empty">
        Capture snapshots of your current material draft to compare variations side by side or restore earlier experiments.
      </p>}
    </div>
  </div>;
}
