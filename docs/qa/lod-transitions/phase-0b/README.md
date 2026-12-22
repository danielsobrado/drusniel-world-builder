# Phase 0B evidence

**Current verdict: ACCEPTED by the user on 2026-12-19**, on the 15 runs on
`1643ea82` (long-run queue item 2), with the open items below still open. The
readiness combination (`rendererAdmissionBudget`, `slicedInstancePublication`,
`initialInstanceUploadSlicing`) is on by default since then. Phase 1 may start.

Earlier verdict: PARTIAL, waiting for the user's decision. Phase 1 had not
started. All 15 approved foreground runs on `49ba31db` are valid. See the
[acceptance report](acceptance-2026-11-30.md) for the results, smaller scope and
open items. The 289–345 ms grassland stalls did not recur: the longest frame in
the six runs was 87.2 ms. Construction's longest frames got worse, at 96–100 ms,
right after reflection work. The gallery last passed on `0131da4a` and was not
rerun.

The [follow-up](follow-up-2026-11-28.md) supersedes the gallery and hardware status in the
initial checkpoint below. The original report and obstructed captures remain
available for comparison.

The [current candidate](current-candidate-2026-11-30.md) records the later source
changes, rebuild and source-integrity validation. It also records the
object-level reflection trace, the opt-in budget trial, and the separate
native batch for the bush LOD publication fix.

## Initial checkpoint

**Status: BLOCKED. Phase 1 is not ready for hardware acceptance.** These
results do not establish a performance improvement over Phase 0. The required
isolated hardware matrix, motion routes, recordings and hitch investigation
remain outstanding.

Tested main: `ffc77ceca793107f6df1cceb268678555b27fdfd` (the remediation
commit `b541104f` is an ancestor).
The checkout had an unrelated modification to `.claude/launch.json`, which was
preserved. Node v22.21.1; Windows, NVIDIA RTX 4080, driver 617.14. No GitHub
Actions were used.

| Check | Result |
| --- | --- |
| `npm ci` | Pass; npm reported five dependency vulnerabilities. |
| Phase 0B targeted `node --test` command | Pass, 59/59. |
| `npm run lint` | Pass. |
| `npm test` | Pass, 5686/5686. Raw log: `tmp/lod-phase-0b-tests.log`. |
| `npm run build` | Pass; Vite reports large chunks and an ineffective dynamic import. |
| `npm run validate:assets:production` | Pass, including all 40 required impostors and resident LOD validation. |
| `npm run qa:vegetation:lod -- --headed --url http://localhost:5173 --out tmp/lod-phase-0b/gallery` | 215/215 checks, 40 configured tree and 26 configured bush prototypes, none missing, zero reported browser errors. This is a functional check, not a timing run. |

The impostors were already rebaked in `18122c36` after the original Phase 0
report. Current source integrity validation passes; no signature was changed or
validation bypassed in this execution. No new asset bake was performed.

The gallery's near and proxy images in `captures/` are **rejected as visual
acceptance evidence**: terrain obscures the view and the trees are too small to
judge silhouettes. The script's checks passing does not establish that its
screenshots are useful. The full gallery is in `tmp/lod-phase-0b/gallery/`;
the unedited report is in `runs/`. Vite also relayed Three.js warnings,
including missing `uv` attributes; the runner records errors but not warnings.

An existing Chrome session and Edge processes were present throughout the
non-timing work. They were not closed by this session. Consequently no native
foreground performance run was attempted or accepted, and there are no
rejected performance samples or measured improvements to report. The cause of
the 216–329 ms grassland stalls, settle delays, diagnostic spikes and the
gallery framing defect remains unresolved. Reversal, revisit, flight, rotation,
rebase, mountain, snow and coastal routes, videos, transition-specific telemetry
and the three-run-per-arm matrix remain outstanding. Exact incremental GPU
transition costs, pinned bytes and automated missing-pixel coverage remain
unmeasured. Experimental performance settings were not enabled by default.
