# Visual realism ledger

20 December 2026 · Evidence ledger of the [visual realism programme](../plans/visual-realism/00-start-2026-12-20.md)

One row per phase. Statuses are per backend and fixture: PLANNED, IMPLEMENTED, CPU_PASS, SOFTWARE_PASS, NATIVE_PASS,
INCONCLUSIVE, FAIL or BLOCKED. CPU tests are not native acceptance. The native campaign runs once, with approval,
under the [long-run queue](../long-run-queue-2026-12-20.md) rules.

## Status

| Phase | Status | Implementation |
|---|---|---|
| P0 contract and control | CPU_PASS. WebGPU and WebGL: PLANNED (no consumer yet) | `6ee91796` |
| P1 recipes | PLANNED | — |
| P2 surface sampling | PLANNED | — |
| P3 surface conditions | PLANNED | — |
| P4 indirect lighting | PLANNED | — |
| P5 atmosphere | PLANNED | — |
| P6 relief | PLANNED | — |
| P7 reflections | PLANNED | — |
| P8 material response | PLANNED | — |
| P9 foliage | PLANNED | — |
| P10 effects | PLANNED | — |
| P11 performance and stability | PLANNED | — |
| P12 acceptance and rollback | PLANNED | — |

## P0 · Contract and control

- **baseSHA:** `43435e1a` (control). **implementationSHA:** `6ee91796`.
- **configDigest** (shipped `config/visual-realism.yaml`, resolved): WebGPU high `ab4cab64` (desktop), WebGPU medium
  `2f379d9e` (reduced), WebGL `9936cad6` (fallback), `?realism=0` `801a1ef4` (off).
- **changedOwners:** `src/config/loadEditorConfig.js` validates the YAML and parses overrides into
  `stylizedSurface.visualRealism`. `src/editor/InfiniteTerrainView.js` resolves `visualProfile` after
  `inspectRendererCapabilities`. `PerfQaHarness` reports it as `meta.visualProfile`. The new helpers are in
  `src/render/realism/`: `validateVisualRealismConfig`, `parseVisualOverrides`, `resolveVisualProfile`,
  `describeVisualCapabilities`, `resolveTerrainVisualProfile`, `realismHash`/`realismHashGpu`/`digestCanonical` and
  `realismMath`.
- **commands:** `node --test test/visual-realism/contracts.test.js` gave 11/11 passing.
  `npm run qa:visual-realism:inventory` wrote the inventory. `npm test` (full, on the P0 working tree) gave 7,519/7,526
  passing. All 7 failures were unrelated to P0:
  - `ConstructionDraftContinuity` and `movementPrepared` failed under full-suite load and pass when run alone.
  - The missing GLB `assets/runtime-sources/underground/mine/mine_ore_hopper_chute.glb`
    (`location-extra-props`).
  - The impostor `prototype-16-albedo-mips` mip 5 coverage (`exploration-runtime`).
  - The settlement plan-version format (`settlementAaaVisualQuality`), with another session's settlement work
    uncommitted in the tree.
  - Readback APIs in the existing `InstanceStagingNativeProbe`/`TerrainArrayNativeProbe` (`webGpuRuntimeContract`).
- **results:**
  - The resolver works as follows. WebGL or an unknown backend gives fallback. WebGPU gives desktop on water quality
    high/ultra or with `?realismQa=desktop`, and reduced otherwise. Mobile is capped at reduced.
  - The config and `?realismProfile`/`?realismOff`/`?realism=0` only lower the profile. A raise or an unknown name is
    recorded as a reason rather than an error.
  - Atmosphere needs proof of filterable half-float, which both r187 backends guarantee. An unknown backend has no
    proof, so atmosphere is turned off there.
  - The P0 vectors from 12-examples are covered: wrap −0.25 → 0.75, phase 4.5 m surviving a 4096 m rebase, and
    10⁷ m. The hash matches an independent reference implementation.
- **off parity:** P0 adds no render consumer. A source scan in the contract test allows only the two wiring files to
  import `src/render/realism/`. Draw order, material keys, bindings, decoded assets, collision and placement are
  therefore unchanged by construction. Each later feature lands with its own shader-string and binding parity test
  against this control.
- **evidencePaths:** `tmp/visual-realism/43435e1a3605e17107aa8afb5ff5c7b2dac0f622/inventory/`. It holds
  `control.json` (versions, Three 0.187.0, lockfile, asset registry and per-YAML SHA-256, profile digests),
  `searches/*.txt` (the four owner searches) and `owners.json` (integration-map owners, all present).
- **fallback:** `?realism=0`, or `enabled: false` in the YAML, gives the canonical off profile.
- **blockers:**
  - The per-material runtime columns of `owners.json` (stage, passes, variant key, bindings, load/dispose owners) are
    marked `pending-runtime-capture`. They need a software or native WebGPU capture, which goes to the integrated
    campaign.
  - Prepared-pass validation of binding, attribute and pipeline budgets, and the per-device-generation memory of
    reasons, belong to P11.
  - The contract-test cases for missing channels and late jobs apply once P1/P2 data and workers exist.
- **next action:** P1 recipe compiler (`bakeSurfaceRecipe`), with its parameter rows under `parameters.P1`.
