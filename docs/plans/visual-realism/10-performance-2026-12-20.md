# P11 · Image stability and bounded work

[Execution index](00-start-2026-12-20.md) · 20 December 2026 · Implementation specification · [Next](11-acceptance-2026-12-20.md)

Respect [pipeline precaching](../../guides/rendering/pipeline-precache-2026-12-25.md), [shared environment work](../rendering/shared-gpu-environment-optimization-2026-12-13.md), [player performance](../../guides/qa/perf-qa-2026-12-22.md) and [native queue](../../queue/shared-gpu-environment-run-queue-2026-12-18.md). P0 limits are ceilings inside existing budgets.

| Cadence | Jobs |
|---|---|
| Offline per revision | P1 planes and mips, coarse transfer, approved archetypes, close geometry and impostors |
| Worker on generation or bounded edits | P3 roof bins, age masks and outlet weights, P4 angular visibility, current room patch bake |
| Quantized state change | P5 tables, P7 current room capture, weather clock and illumination inputs |
| Per visible frame | Existing transforms, light uniforms, wind, active effects, requested near samples |
| Missing data or pressure | Existing base materials, ambient, analytic haze and standard geometry |

Register resources with existing stream owner. Each ticket contains world epoch, device generation, slot key, content digest, build generation and abort signal. State order is missing → requested → building → CPU ready → GPU preparing → ready → published → retired. Only the current ticket may advance. Check before starting, after each await, before upload and at publication. On cancellation drop transient references and release owned buffers exactly once. Pending draws retain last complete generation until retirement is safe. On device loss discard pending GPU results, preserve validated CPU products, bump generation and prepare through the same admission path. Never publish two epochs as one set.

For storage keys include schema, algorithm revision, seed domain, normalized recipe and material IDs, source hashes and relevant config. Add geometry and aperture digest for room or shelter products, bake lighting for probes, quantized weather for LUTs and atlas signature for foliage. Exclude transient camera and GPU state for stable assets. Normalize object keys lexicographically, retain array order, reject NaN, hash canonical UTF-8 bytes with existing DDC. On short read, unknown schema or bad digest evict only that entry, retry once from authoritative input, then use fallback and log the cause.

## Queue order

Coalesce by slot and generation. Preserve collision, terrain readiness, player entry, current draw preparation and visible geometry priority. After those sort visual requests lexicographically by occupied room first, visible first, fewer frames to visibility, smaller upload, UTF-8 slot key. Predicted frames = `ceil(max(0,distanceM-readyRadiusM)/max(.1,approachSpeedMps)*60)` capped at 3600. Admit P0 worker count and one new GPU preparation at a time. Take smaller of remaining host and profile upload budgets. Reserve decoded, staging, in-flight, old and replacement bytes before starting. Never defer all future jobs behind an oversized head item.

Chunk 512² uploads by complete rows with padded stride `ceil(rowBytes/256)*256` where required. RGBA8 base mip has 2048 bytes per row. A 512 KiB allowance fits 256 rows. Use partial upload only if the binding supports it. Otherwise prepare off the critical path via existing bulk asset route before residency or retain fallback. Distinguish logical bytes from actual hardware uploads. Reject resources larger than total budget.

Precompile actual main, shadow, reflection, depth and post variants, including binding layout and backend. Keep pass differences in owner's cache key. Uniform amount, seed, weather and light keys never generate programs. No new viewport texture nodes, per-object material instances, global post passes, camera readbacks or synchronous GPU waits. Exclude POM and P7 capture recursion from auxiliary passes. Reuse shared alpha clipping and deformation across colour, shadows and depth. Distinguish invalid pipeline, compile error and budget rejection.

## Stability

Apply changes only to existing temporal consumers. Require motion vector or matching previous object transform and camera matrices, previous depth and valid history. Otherwise use current spatial path. No new standalone TAA pass.

1. Reconstruct previous clip coordinates. Static point uses `previousRenderPosition=currentRenderPosition+currentOrigin-previousOrigin` before previous matrix. For moving foliage subtract current deformation and evaluate previous transform, wind and phase. Use engine clip-to-UV transform, backend depth range and reversed-depth settings. Account for jitter exactly once. Reject w≤0 and UV outside [0,1].
2. Reject history on changed world/device, projection, resolution, camera cut, invalid origin transform, untracked replacement, material generation, room switch or stale motion. At valid UV reject `abs(zPred-zHistory)>max(.02,.01*zPred)` for linear depths in metres, normal dot <.85 or alpha coverage change above .15. Missing data implies zero history.
3. Clamp history to current 3×3 RGB component min/max in scene-linear space. Adjust pre-exposed history by currentExposure/previousExposure when needed. For motion in pixels use `w=.90*exp(-motion/24)*(1-reactive)`. Set reactive=1 for sparks, disocclusion and fresh provisional swaps, .75 for moving leaves, .5 for water and 0 for stable surfaces. Use maximum active response. Output mix(current,history,w). No second filtering atop an accepted history rule.
4. For existing stochastic LOD handoffs use the same mark in both bins and all geometry passes. Source survives u≥fade, replacement u<fade. Use existing blue-noise threshold in stable instance UVs, otherwise P0 instance random per connected element. Retain old geometry if replacement is unavailable. Preserve existing failed continuous-LOD exclusion.

## Incremental budgets and failure order

Proposed ceilings at 2560×1440 native desktop WebGPU. Measure combined delta directly. Individual allowances diagnose overruns and never waive an existing stricter gate.

| Work | ms allowance |
|---|---:|
| P1–2 and P8 sampling and response | .50 |
| P3 conditions | .30 |
| P4 and P9 spatial lighting and plant deltas | .70 |
| P5 atmosphere and localized fog | .60 |
| P6 relief | .50 |
| P7 reflections | .60 |
| P10 VFX | .30 |
| **Total** | **3.50** |

Budget P11 inside affected group. At 60 Hz each frame has 16.6667 ms. Allowable GPU increase for desktop is `max(0,min(3.50,1000/60-controlGPU95))` ms. A pre-existing miss remains a miss. Never sum unrelated category percentiles. Record requested, admitted, cancelled, late, evicted, fallback reason, CPU build/queue/upload p50/p95/max, pending and retained bytes, shader size, compile duration and actual pass misses by family. Report untracked GPU work explicitly. Use existing timestamps and submitted pass boundaries. A merged output pass cannot supply separate material timings. Attribute only with isolated controls.

Under pressure evict unpinned least-recently-used pages with ID tie-break, cancel invisible staged jobs, drop live P7 cube, then P2 microdetail, P6 high tier, P5 extra volume samples and halve P10 cosmetic capacity in order. Continue to verified old path if still over. Never drop safety meshes, gameplay particles, collision or proxy coverage. Use same order on incompatible bindings, skipping irrelevant items. Recover one step only after 120 consecutive frames below 75% of memory limit and with headroom in existing scheduler. Freeze quality during fixed-tier A/B and report any forced loss as failure.

Test `test/visual-realism/lifecycle.test.js` and `stability.test.js` with aborts at every state, duplicate tickets, A→B→A teleports, late completions, unsupported uploads, GPU recovery, corruption, ten unload cycles, flat history, sudden motion, pre-exposure changes and complementary LOD thresholds. Require zero work after release, zero synchronous gameplay compiles, no retained references after retirement and no new shader source for a pure weather update.
