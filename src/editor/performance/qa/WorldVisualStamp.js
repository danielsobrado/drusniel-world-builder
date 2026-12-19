/**
 * A reproducibility stamp for visual QA: world, pose, clock, weather and source,
 * shown in a corner of the page and burnt into the look harness's saved shots, so a
 * screenshot alone is enough to cut back to the same view (`__worldVisualQa.goTo`).
 */
const round = (value, step) => Math.round(value / step) * step;
const fixed = (value, digits) => Number(value.toFixed(digits));

/** The pose and conditions of the current view, in `cut`/`setLighting` terms. */
export function worldVisualStamp(editor, world = 'procedural') {
  const views = editor.viewModeController, origin = editor.terrainView.floatingOrigin;
  const fly = views.mode === 'fly';
  const camera = fly ? views.freeFly.camera : views.camera;
  const canonical = origin.toCanonical(camera.position.x, camera.position.z);
  const ground = editor.terrainView.getWorldHeight(camera.position.x, camera.position.z);
  const yaw = fly ? camera.rotation.y : editor.playerController.yaw;
  const pitch = fly ? camera.rotation.x : editor.playerController.pitch;
  const weather = editor.weatherSettings ?? {};
  return {
    world, mode: fly ? 'fly' : 'player',
    x: fixed(canonical.x, 1), z: fixed(canonical.z, 1),
    ...(fly ? { heightAboveGround: fixed(Math.max(0.1, camera.position.y - ground), 1) } : {}),
    yaw: fixed(yaw, 3), pitch: fixed(pitch, 3),
    // The editor's orthographic camera has no fov: leave it to goTo's default.
    ...(Number.isFinite(views.camera.fov) ? { fov: Math.round(views.camera.fov) } : {}),
    hour: fixed(round(editor.dayNightCycle?.hour ?? 12, 0.05), 2), day: fixed(editor.dayNightCycle?.dayCount ?? 0, 2),
    weather: weather.weatherMode ?? 'off', weatherIntensity: fixed(weather.weatherIntensity ?? 0, 2),
  };
}

/** Two short lines: a human summary, then the exact `goTo` argument. */
export function formatWorldVisualStamp(stamp, source = 'working tree') {
  const where = `${stamp.world} ${stamp.mode} x${stamp.x} z${stamp.z}${stamp.heightAboveGround ? ` +${stamp.heightAboveGround}m` : ''}`;
  const view = `yaw ${stamp.yaw} pitch ${stamp.pitch} fov ${stamp.fov ?? '-'}`;
  const when = `${stamp.hour}h d${stamp.day} ${stamp.weather}${stamp.weather === 'off' ? '' : ` ${stamp.weatherIntensity}`}`;
  return [`${source} | ${where} | ${view} | ${when}`, `goTo(${JSON.stringify(stamp)})`];
}

/**
 * The look harness's progress, shown above the stamp so a stalled window says which QA
 * shot it is on and what it is waiting for: `QA stonehold-off-12 · 24/24 · loading world ilondar · 312 s`.
 */
export function formatWorldVisualRunStatus(status, now = Date.now()) {
  if (!status?.id) return null;
  const count = Number.isFinite(status.index) && Number.isFinite(status.total) ? ` · ${status.index}/${status.total}` : '';
  const seconds = Number.isFinite(status.since) ? ` · ${Math.max(0, Math.round((now - status.since) / 1000))} s` : '';
  return `QA ${status.id}${count}${status.phase ? ` · ${status.phase}` : ''}${seconds}`;
}

/** The frozen snapshot's revision, or the working tree under a live dev server. */
export async function worldVisualSource() {
  try {
    const response = await fetch('/__worldVisualSource');
    if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
      const snapshot = await response.json();
      if (snapshot.sourceSha) return `src ${snapshot.sourceSha.slice(0, 8)}`;
    }
  } catch { /* no snapshot server: a live dev server */ }
  return 'working tree';
}

/** The stamp in the page's bottom-left corner; hidden with the rest of the capture UI. */
export class WorldVisualStampOverlay {
  constructor(read, { intervalMs = 250 } = {}) {
    this.element = document.createElement('div');
    this.element.dataset.captureUi = '';
    this.element.dataset.worldVisualStamp = '';
    Object.assign(this.element.style, {
      position: 'fixed', left: '6px', bottom: '6px', zIndex: '9999', pointerEvents: 'auto', userSelect: 'text',
      font: '11px/1.35 ui-monospace, Consolas, monospace', color: '#f2f2f2', background: 'rgba(0,0,0,.55)',
      padding: '3px 6px', borderRadius: '3px', whiteSpace: 'pre', maxWidth: 'calc(100vw - 12px)', overflow: 'hidden',
    });
    document.body.append(this.element);
    const update = () => { try { this.element.textContent = read().join('\n'); } catch { /* scene mid-load */ } };
    update();
    this.timer = setInterval(update, intervalMs);
  }
  dispose() { clearInterval(this.timer); this.element.remove(); }
}
