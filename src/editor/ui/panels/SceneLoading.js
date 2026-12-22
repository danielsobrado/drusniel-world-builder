import { assetFileName, trackStreamingSettle } from '../loadingSources.js';

/** How long a failed session stays up, so the step that died can be read. */
const FAILURE_DISPLAY_MS = 2600;
/** Head start the download step gets before a map load reports importing. */
const MAP_FETCH_STEP_MS = 400;

function showFailure(session, error) {
  session.fail(error);
  setTimeout(() => session.finish(), FAILURE_DISPLAY_MS);
}

/** Runs world loads and scene reloads behind the loading overlay. */
export class SceneLoading {
  constructor() {
    this.tracker = null;
    this.streamingProbe = null;
    this.reloadSession = null;
  }

  attachTracker(tracker) {
    this.tracker = tracker;
  }

  /**
   * Lets map loads wait on chunk streaming after the import returns.
   *
   * `loadMapUrl` resolving does not mean the world is ready — it means the document
   * is applied and residency has been re-centred. The chunks themselves arrive over
   * the following seconds, which is the window that previously looked like the
   * overlay being stuck on nothing.
   */
  attachStreamingProbe(probe) {
    this.streamingProbe = probe;
  }

  async settleStreaming(session, stepId) {
    if (!this.streamingProbe || !session) return;
    session.start(stepId);
    await trackStreamingSettle({ session, ...this.streamingProbe });
  }

  /**
   * Runs work behind the loading overlay, handing the session to the callback so
   * it can advance its own steps.
   *
   * On failure the session is left on screen for a moment rather than closed
   * immediately: the toast that follows is transient, and the panel is the only
   * place that names *which* step died.
   */
  async run({ title, steps, detail = '' }, work) {
    if (!this.tracker) return work(null);
    const session = this.tracker.begin({ title, steps, detail });
    try {
      const result = await work(session);
      session.finish();
      return result;
    } catch (error) {
      session.fail(error);
      this.failReload(error);
      setTimeout(() => session.finish(), FAILURE_DISPLAY_MS);
      throw error;
    }
  }

  /**
   * A map load whose stages are not individually observable — `loadMapUrl`
   * fetches, imports and rebuilds inside one call.
   *
   * Rather than fake granularity, the download is given a real head start and the
   * rest is reported as one step with the file named. A bar that lies about which
   * stage it is in is worse than a coarse one that does not. Flows whose stages we
   * *do* control call `run` directly and advance the steps for real.
   */
  async runMapLoad(label, url, load) {
    const options = {
      title: `Loading ${label}`,
      steps: [
        { id: 'fetch', label: 'Downloading map' },
        { id: 'import', label: 'Importing world and rebuilding terrain' },
        { id: 'stream', label: 'Streaming chunks into view' },
      ],
      detail: assetFileName(url),
    };
    return this.run(options, async (session) => {
      if (!session) return load();
      session.start('fetch');
      const toImport = setTimeout(() => session.start('import'), MAP_FETCH_STEP_MS);
      let result;
      try {
        result = await load();
      } finally {
        clearTimeout(toImport);
      }
      await this.settleStreaming(session, 'stream');
      return result;
    });
  }

  /**
   * Opens a terminal notice for the flows that end by navigating away.
   *
   * These sessions are never finished on purpose: the page is about to reload, and
   * closing the panel first would leave the window blank and unexplained for the
   * whole navigation. Whatever replaces it is a fresh boot with its own overlay.
   */
  showReload(title, detail = '') {
    this.reloadSession = this.tracker?.begin({
      title,
      steps: [{ id: 'reload', label: 'Reloading the scene' }],
      detail,
    }).start('reload');
  }

  /** Take down the reload notice when the reload never came. */
  failReload(error) {
    const session = this.reloadSession;
    this.reloadSession = null;
    if (session && !session.closed) showFailure(session, error);
  }
}
