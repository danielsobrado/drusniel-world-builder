import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PreviewScene, disposeModel } from './preview-scene.js';

const $ = id => document.getElementById(id);
const view = new PreviewScene($('viewport'));
const loader = new GLTFLoader();
let files = new Map(), manifest = null, sequence = 0, folderSequence = 0;

async function loadModel(reframe = false) {
  const current = ++sequence;
  const record = manifest?.records.find(r => r.id === $('prototype').value);
  const output = record?.outputs.find(o => o.id === $('lod').value);
  const file = files.get(output?.file);
  if (!file) return;
  $('status').textContent = 'Loading ' + output.file;
  try {
    const bytes = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hash = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
    if (hash !== output.sha256) throw new Error('File hash mismatch.');
    const gltf = await loader.parseAsync(bytes, '');
    if (current !== sequence) { disposeModel(gltf.scene); return; }
    view.replace(gltf.scene, reframe || !view.model);
    $('status').textContent = [record.id, record.species, output.id, output.triangles + ' triangles', (output.bytes / 1024).toFixed(1) + ' KiB', 'SHA-256 verified'].join('\n');
  } catch (error) {
    if (current === sequence) $('status').textContent = error.message;
  }
}

$('files').addEventListener('change', async event => {
  const folder = ++folderSequence;
  ++sequence;
  $('prototype').disabled = $('lod').disabled = true;
  manifest = null;
  const next = new Map();
  try {
    for (const file of event.target.files) {
      const path = file.webkitRelativePath.split('/').slice(1).join('/');
      next.set(path, file);
    }
    const candidate = JSON.parse(await next.get('manifest.json').text());
    if (folder !== folderSequence) return;
    if (candidate.version !== 1 || !Array.isArray(candidate.records) || !candidate.records.length) throw new Error('Invalid candidate manifest.');
    files = next;
    manifest = candidate;
    $('prototype').replaceChildren(...manifest.records.map(r => new Option(r.id, r.id)));
    $('lod').value = 'lod0';
    $('prototype').disabled = $('lod').disabled = false;
    await loadModel(true);
  } catch (error) {
    if (folder === folderSequence) $('status').textContent = 'Select a candidate directory containing manifest.json: ' + error.message;
  }
});
$('prototype').addEventListener('change', () => loadModel(true));
$('lod').addEventListener('change', () => loadModel());
$('reset').addEventListener('click', () => view.frame());
for (const id of ['azimuth', 'elevation', 'ambient']) $(id).addEventListener('input', () =>
  view.light(Number($('azimuth').value), Number($('elevation').value), Number($('ambient').value)));
window.addEventListener('pagehide', event => { if (!event.persisted) { ++sequence; view.dispose(); } });
