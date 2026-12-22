# Player entry and world readiness (2026-12-18)

Entering player mode, teleporting by the world map, returning from a location and
restoring a saved walk all go through one gate: the player is held behind an opaque
curtain while the real gameplay scene renders under it, and released only once the
world around them is ready.

## Root causes found (audit of `b3499745`)

1. **Player mode activated on the click.** `ViewModeController.enterWalkMode` enabled
   the player at once; `watchWalkModeEntry` then put a *compact* card over the live
   world and closed it after twelve frames with `loading === 0` — or after 20 s, ready
   or not. `loading` only counts chunk slots in flight: it said nothing of commits
   waiting to install, collision, scatter rebuilds, variant installs or draws still
   compiling, so the player moved through a world still assembling.
2. **A complete readiness read already existed, but only for QA.**
   `WorldVisualQa.readiness()` combined terrain, commits, `getPreparationStatus()`,
   collision, construction and reflections. Production never asked it.
3. **Trees vanished and came back during streaming.** `TreeManifestStore.get` returns
   `null` whenever a chunk's context signature moves (rocks streaming into the chunk,
   variant prototypes arriving per biome, a palette revision), although its last
   placements are still cached. `iterateTreeLod` skipped such chunks, so the next
   publication drew them empty until the rebuilt manifest landed. Fixed in
   `ec695840`: fall back to `peek()`.
4. **Turning exposed work nobody had done.** A first-person spawn faces one way;
   draws, LOD selections and pipelines that only another heading needs were first
   met when the player turned.

Not changed, because they already hold: the staged tree/scatter publication waits for
replacement draws before swapping (`InstancePublicationPlan.publish` →
`waitForInitialInstanceDraws`), LOD bands cross-fade with hysteresis
(`buildChunkLodPlan` transition states), and the post-first-frame impostor/meadow
stalls are documented as fixed in
[startup shader optimization](../../reports/performance/startup-shader-optimization-2026-12-02.md).

## Pieces

| Piece | Role |
|---|---|
| `src/editor/world/WorldReadiness.js` | `readWorldReadiness()` — one read of every subsystem's own status, split into `world` (terrain resident, nothing loading, no pending commits, collision), `assets` (scatter queues, staged rebuilds, variants, settlements, towns, objects, geology, construction) and `gpu` (draw preparation, material bakes, reflections). Also returns `work` (units of remaining work across those subsystems, used by the step bar and stall timeout). Far terrain, minimap and the ambient/valley ground layers are **optional**: reported, never blocking. Counters and queue sizes only, no scene traversal. |
| `src/editor/player/PlayerEntryTransition.js` | The state machine below. Holds `PlayerController.entryBlocked` (no movement, no look). |
| `src/editor/ui/loadingSources.js` → `watchPlayerEntry` | Starts an entry on a real mode change into walk mode; leaving walk mode abandons a pending one. |
| `LoadingSession.setActions` / `instant` | Card buttons (cancel, keep waiting, enter anyway); `instant` makes the curtain opaque from its first frame instead of fading in over the unready world. |

```text
IDLE → VALIDATING_SPAWN → PREPARING_WORLD → PREPARING_ASSETS → PREPARING_GPU
     → STABILIZING (look sweep, then settled frames) → READY → PLAYING
                    ↘ FAILED (timeout, scenery error, bad spawn): Keep waiting | Enter anyway | Back to editor
```

- **Warm destinations skip the curtain.** If the read is ready when the entry starts
  (walking back over resident ground), the player is released at once.
- **Waves send it back.** Each frame re-reads readiness; a stage that regresses (a new
  streaming wave, a rebuild the sweep triggered) moves the entry back to that stage.
- **Look sweep.** `lookSweepSteps` headings, `framesPerHeading` frames each, drawn
  behind the curtain, then the original yaw/pitch is restored. Every heading is
  covered, not only the spawn frustum. `setPose` invalidates temporal history on
  each heading, so post-processing history restarts from the final view.
- **Frame stability.** `settleFrames` consecutive frames under `hitchFrameMs`. If
  everything is ready but frames never settle within `stabilizeMaxMs`, the player is
  released and the entry is flagged `unstable` and logged — slow hardware, not missing
  content.
- **A timeout measures a stall, not a total — and is never ready (`8dc55f7a`).**
  `timeoutMs` fires only after that long with no progress (`readiness.work` has not
  dropped below its lowest value so far and no later stage has been reached), so a
  slower GPU still compiling pipelines is not failed just for being slow. `maxWaitMs`
  caps the total wait for work that rises and falls without finishing. On either
  timeout the card names what is still missing and offers **Keep waiting** (restarts
  the clocks from the current stage and work), **Enter anyway** (logged with the
  blockers) or **Back to editor**.
- **Monotonic step progress (`8dc55f7a`).** Within each step, the progress bar counts
  real remaining work (`terrain.loading + terrain.pendingCommits + !collision` in
  `PREPARING_WORLD`; `readiness.work` in later stages) against the deepest backlog seen
  for that step and never moves backwards, so a flickering blocker or new wave holds
  the bar instead of bouncing the percentage.
- **Absent models in dev checkouts (`8dc55f7a`).** The Vite dev server serves `404`
  for missing files under `/assets/` (`scripts/missing-asset-plugin.mjs`) instead of
  the SPA `index.html` fallback. In dev builds (`absentIsOptional = import.meta.env?.DEV === true`),
  `StylizedVariantResidency` records `404`s in `absent` (never retried, excluded from
  blocking `errors`), and rock collision/blockers (`RockCollisionSource`,
  `RockManifestStore`) treat absent rock models as empty so a partial asset checkout
  can still enter the world. Production builds keep missing models as blocking errors.
- **Superseded and cancelled.** A new entry (a teleport during an entry) replaces the
  pending one; leaving walk mode drops it.
- **Pointer lock.** The click that spawns the player still requests the lock (the
  browser needs that gesture); input is ignored until release. If the lock was
  released meanwhile (Escape to reach Cancel), the HUD's click-to-play prompt
  re-acquires it after release.
- **Who is exempt.** QA harness runs (`harnessActive`) keep their own readiness and
  timing; locations (`groundOverride`) keep `LocationRuntime`'s curtain.

## Startup menu

`src/editor/startup/` — shown before `startEditor()`, as plain DOM over the loading key
art, so no GPU work starts until the player chooses:

| Choice | What happens (all through existing paths) |
|---|---|
| Continue | Reopens the last world; restores the browser save if it was made in that world; puts the player back through `CameraCutCoordinator.cut`, so the entry gate holds them until the spot is ready. |
| Ilondar | Boots `settings/ilondar-authored-natural-world.json` through the usual `?settings=` boot (`history.replaceState`, so reload reopens it). |
| Demo World | The built-in deterministic procedural world (bare boot), same renderer and streaming. |
| Import World | Picks an Azgaar full JSON export, then runs the editor's own `EditorUi.importMapFile`. |
| Settings | Graphics quality (the post-processing presets), default world, skip the menu. |

- **Never in the way of links or automation.** Any query string (QA runs, `?settings=`,
  the scene-settings reload handoff) or `navigator.webdriver` boots as before; `?menu`
  always shows it. Renderer recovery restarts the editor directly, without the menu.
- **Last session.** `trackLastSession` writes the world and canonical pose every 5 s and
  on `pagehide`, only for pages whose URL is a menu world (no QA parameters).
- **Storage.** `localStorage` keys `drusniel.startup.v1` (preferences) and
  `drusniel.lastSession.v1`; unreadable values fall back to the defaults.
- **Limits.** The Demo World is the procedural sandbox, not a curated small Azgaar map:
  it has no Azgaar settlements or rivers. A purpose-made demo map needs an Azgaar export
  and is open. A world whose settings trigger the scene-settings reload handoff loses
  the Continue pose on that reload.

## Configuration — `config/exploration.yaml` → `playerEntry`

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | `false` restores immediate hand-over. |
| `settleFrames` | `12` | Consecutive frames under `hitchFrameMs` required after the sweep. |
| `hitchFrameMs` | `50` | A slower frame restarts the settle count. |
| `lookSweepSteps` | `4` | Headings drawn behind the curtain. |
| `framesPerHeading` | `3` | Frames held at each heading. |
| `stabilizeMaxMs` | `8000` | Release (flagged unstable) when ready but frames never settle. |
| `timeoutMs` | `60000` | Stall timeout with no progress (`readiness.work` never falls and no later stage is reached); then the failure card, never a silent release. |
| `maxWaitMs` | `300000` | Cap on the whole wait, for work that rises and falls without ever finishing. |

The readiness envelope itself is not a new set of distances: it is whatever the
streaming configuration already keeps resident around the focus (terrain
`loadRadius`, scatter `placementPreparationRadius`, the LOD radii), so it follows
world scale and quality settings and adds no residency of its own.

## Evidence

Unit tests: `tests/playerEntryTransition.test.js`, `tests/StylizedVariantResidency.test.js`,
`tests/loadingTracker.test.js`, `tests/movementPrepared.test.js` (stale-manifest case).
Browser smoke check (2026-12-18, partial laptop checkout with 88/128 runtime GLBs on
Vite dev server `5174`, Ilondar walk-mode entry): completed in ~70 s without timing
out, showed real per-step counts, stayed monotonic from 37 % to 100 % with no
`scenery:meadow` flicker, and reached "Click the world to play". Live timing evidence
(cold and warm entry, immediate 360° turn, walking off at release, teleport into
unprepared ground, frame traces) is queued as item 41 in the
[long-run queue](../../queue/long-run-queue-2026-12-23.md); it opens test windows, so it does not
run while the PC is in use.
