// Reads a V8 heap snapshot file (too large for JSON.parse) and explains who keeps buffers created in an id range alive.
import { readFileSync } from 'node:fs';

/** Parses the integer array that follows `"key":[` in a byte buffer. */
function integers(bytes, key, expected) {
  const start = bytes.indexOf(`"${key}":[`);
  if (start < 0) throw new Error(`no ${key}`);
  const out = new Uint32Array(expected);
  let at = start + key.length + 4, count = 0, value = 0, digits = false;
  for (;; at++) {
    const byte = bytes[at];
    if (byte >= 48 && byte <= 57) { value = value * 10 + byte - 48; digits = true; continue; }
    if (digits) { out[count++] = value; value = 0; digits = false; }
    if (byte === 93) break;
  }
  if (count !== expected) throw new Error(`${key}: ${count} of ${expected}`);
  return out;
}

export function explainBuffers(path, { minId, maxId, minBytes = 1024 }) {
  const bytes = readFileSync(path);
  const metaEnd = bytes.indexOf('"nodes":[');
  const meta = JSON.parse(bytes.subarray(0, metaEnd).toString('utf8').replace(/,\s*$/, '') + '}').snapshot;
  const nodeFields = meta.meta.node_fields, edgeFields = meta.meta.edge_fields;
  const N = nodeFields.length, E = edgeFields.length, n = f => nodeFields.indexOf(f), e = f => edgeFields.indexOf(f);
  const nodes = integers(bytes, 'nodes', meta.node_count * N), edges = integers(bytes, 'edges', meta.edge_count * E);
  const stringsAt = bytes.lastIndexOf('"strings":[') + '"strings":'.length;
  const strings = JSON.parse(bytes.subarray(stringsAt, bytes.lastIndexOf('}')).toString('utf8'));
  const nodeTypes = meta.meta.node_types[0], edgeTypes = meta.meta.edge_types[0];
  const name = i => strings[nodes[i * N + n('name')]], type = i => nodeTypes[nodes[i * N + n('type')]], id = i => nodes[i * N + n('id')], size = i => nodes[i * N + n('self_size')];
  const total = meta.node_count, first = new Uint32Array(total + 1);
  for (let i = 0; i < total; i++) first[i + 1] = first[i] + nodes[i * N + n('edge_count')];
  const isWeak = k => edgeTypes[edges[k * E + e('type')]] === 'weak';
  const target = k => edges[k * E + e('to_node')] / N;
  const label = k => { const t = edgeTypes[edges[k * E + e('type')]], v = edges[k * E + e('name_or_index')]; return t === 'element' || t === 'hidden' ? `[${v}]` : strings[v]; };
  // Shortest strong path from the root to every node.
  const parent = new Int32Array(total).fill(-1), via = new Int32Array(total).fill(-1), queue = new Uint32Array(total);
  let head = 0, tail = 1;
  parent[0] = 0;
  while (head < tail) {
    const i = queue[head++];
    for (let k = first[i]; k < first[i + 1]; k++) {
      if (isWeak(k)) continue;
      const j = target(k);
      if (parent[j] === -1) { parent[j] = i; via[j] = k; queue[tail++] = j; }
    }
  }
  const groups = new Map(), bySize = {};
  let allBytes = 0, allCount = 0;
  for (let i = 0; i < total; i++) {
    if (name(i) !== 'system / JSArrayBufferData') continue;
    allBytes += size(i); allCount++;
    // The data node's id is invented when the snapshot is taken; its ArrayBuffer keeps the id from its creation.
    const owner = parent[i];
    if (size(i) < minBytes || owner < 0 || id(owner) <= minId || id(owner) > maxId) continue;
    const steps = [];
    for (let j = i; j !== 0 && parent[j] !== -1 && steps.length < 40; j = parent[j]) steps.push(`${name(parent[j]).slice(0, 60)}${via[j] >= 0 ? '.' + String(label(via[j])).slice(0, 50) : ''}`);
    const key = steps.slice(0, 16).join('  <  ').replace(/\[\d+\]/g, '[#]').replace(/@\d+/g, '');
    const group = groups.get(key) ?? { key, count: 0, bytes: 0, sizes: {}, fullPath: steps };
    group.count++; group.bytes += size(i); group.sizes[size(i)] = (group.sizes[size(i)] ?? 0) + 1;
    groups.set(key, group);
    bySize[size(i)] = (bySize[size(i)] ?? 0) + 1;
  }
  return { nodes: total, edges: meta.edge_count, snapshotMiB: +(bytes.length / 2 ** 20).toFixed(1), allBuffers: { count: allCount, MiB: +(allBytes / 2 ** 20).toFixed(1) },
    matched: { count: [...groups.values()].reduce((a, g) => a + g.count, 0), MiB: +([...groups.values()].reduce((a, g) => a + g.bytes, 0) / 2 ** 20).toFixed(4) },
    bySize, groups: [...groups.values()].sort((a, b) => b.bytes - a.bytes).slice(0, 25) };
}
