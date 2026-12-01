import React, { useMemo, useState } from 'react';
import { nodeKindForRole, TEXTURE_CATEGORIES } from './MaterialLabTextures.js';

export function MaterialLabAssetBrowser({
  assets, canAddNode, importing, importMode, onImportModeChange, onTriggerImport, onAddTextureNode,
}) {
  const [category, setCategory] = useState('All');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return assets.filter(asset => {
      if (category !== 'All' && (asset.category ?? 'Imported') !== category) return false;
      if (!q) return true;
      return asset.label.toLowerCase().includes(q)
        || asset.id.toLowerCase().includes(q)
        || (asset.channels ?? '').toLowerCase().includes(q);
    });
  }, [assets, category, query]);

  return <div className="material-lab-subpanel">
    <div className="material-lab-subbar">
      <input
        type="search"
        placeholder="Search CC0 textures & noise…"
        aria-label="Search CC0 textures"
        value={query}
        onChange={event => setQuery(event.target.value)}
      />
      <select aria-label="Texture category" value={category} onChange={event => setCategory(event.target.value)}>
        {TEXTURE_CATEGORIES.map(cat => <option key={cat} value={cat}>{cat}</option>)}
      </select>
      <select aria-label="Import mode" value={importMode} onChange={event => onImportModeChange(event.target.value)}>
        <option value="auto">Auto-detect map</option>
        <option value="albedo">Color map (sRGB)</option>
        <option value="orm">Data / Rough / ARM</option>
        <option value="normal">Normal map (Linear)</option>
        <option value="height">Height map (Linear)</option>
      </select>
      <button type="button" disabled={importing} onClick={onTriggerImport}>
        {importing ? 'Importing…' : 'Import PNG / WebP / JPG'}
      </button>
    </div>
    <div className="material-lab-asset-grid">
      {filtered.map(asset => {
        const src = asset.url.startsWith('data:') ? asset.url : `${import.meta.env.BASE_URL}${asset.url}`;
        const kind = nodeKindForRole(asset.role ?? 'color');
        return <div key={asset.id} className="material-lab-asset-card">
          <img src={src} alt={asset.label} loading="lazy" />
          <div className="material-lab-asset-meta">
            <strong title={asset.label}>{asset.label}</strong>
            <span className={`material-lab-badge ${asset.role ?? 'color'}`}>{asset.role ?? 'color'}</span>
            {asset.channels && <small>{asset.channels}</small>}
          </div>
          <button
            type="button"
            disabled={!canAddNode}
            onClick={() => onAddTextureNode(kind, asset.id)}
            title={`Add ${kind} node using ${asset.label}`}
          >+ Node</button>
        </div>;
      })}
      {filtered.length === 0 && <p className="material-lab-empty">No textures match the current filter.</p>}
    </div>
  </div>;
}
