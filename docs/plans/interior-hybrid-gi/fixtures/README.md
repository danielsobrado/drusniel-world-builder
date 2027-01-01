# Marlne interior controls · 15 December 2026

**P0.2 PASS for fixture repeatability and static route checks.** Gameplay continuity, native timing, reference matching and owner approval remain open. Source control [c35a2f1](https://github.com/danielsobrado/drusniel-world-builder/commit/c35a2f16e4f7c6b92b45a21ba6569b7cdc0a66e1). [Tracker](../implementation-tracker-2026-12-19.md) · [Acceptance](../acceptance-2026-12-15.md) · [Original manifest](https://github.com/danielsobrado/drusniel-world-builder/blob/48bfc20194d6b04becc33a9a5a36c1db10e3079b/docs/plans/interior-hybrid-gi/fixtures/marlne.json) · [Current check](marlne.json) · [Route definitions](../../../../config/qa/interior-review.yaml).

Ilondar seed `550306385`, world seed `918273`, burg **11**, Marlne. This generated plan has all three enterable roles. Burg 18 lacked an enterable tavern in the inspected plan and remains the separate performance workload. Keep the original granite-slate synthetic series for diversity comparisons. This town uses limestone-slate with old-market dressing.

## What the camera shows

These are isolated **640 × 360** headless Chromium WebGPU captures on Google SwiftShader. Each pair uses the same camera, Highfield clear sky, 68° vertical FOV, eye 1.7 m above terrain, ACES Filmic exposure 1.0752 and no MSAA. The animated fire was running. Small changes around flames can occur between frames. The full town, post stack and exterior batches were excluded. The isolated renderer loaded the selected timber, plaster and stone sets plus the GLB atlas for scanned views. All six browser geometry counts matched the CPU controls.

| View | Procedural fallback | Scanned pack enabled |
| --- | --- | --- |
| Tavern | ![Tavern control](review-tavern-room-procedural.jpg) | ![Tavern with scans](review-tavern-room-scanned.jpg) |
| Table and side window | ![Table control](review-tavern-tabletop-procedural.jpg) | ![Table with scans](review-tavern-tabletop-scanned.jpg) |
| Chapel | ![Chapel control](review-chapel-room-procedural.jpg) | ![Chapel with pack loaded](review-chapel-room-scanned.jpg) |
| House | ![House control](review-house-room-procedural.jpg) | ![House with scans](review-house-room-scanned.jpg) |

**Review notes.** Tableware reads more clearly with the scans. The edge of the tabletop is still a straight slab. The beam spacing and bright, blank windows repeat across rooms. The chapel loses timber detail above the pews. A small pale block appears above the tavern fire where the antlers should be. Inspect the chimney mount against the stepped stone and low ceiling. Preserve these images when fixing defects.

## Hearth correction

The old wall mount sat 43 cm from the wall while the chimney projected up to 52 cm. The new placement fits wall art between the mantel and first joist, accounts for the back of a scan and omits the decoration when it cannot fit. The antlers now read against the stone. Their thin edges still need review in motion.

| Camera | Original at [48bfc20](https://github.com/danielsobrado/drusniel-world-builder/commit/48bfc20194d6b04becc33a9a5a36c1db10e3079b) | Corrected |
| --- | --- | --- |
| Tavern with scans | ![Before](review-tavern-room-scanned.jpg) | ![Antlers visible](corrected-tavern-room-scanned.jpg) |
| House with scans | ![Before](review-house-room-scanned.jpg) | ![House wall art visible](corrected-house-room-scanned.jpg) |
| House fallback | ![Before](review-house-room-procedural.jpg) | ![House procedural wall art visible](corrected-house-room-procedural.jpg) |

**Reviewed drift.** The checker rejected the first comparison. Only the procedural house payload changed. Shortening two decorative strips put each below the builder’s 1.1 m subdivision limit. The current check records 15,291 vertices (−8), 7,441 triangles (−4) and 1,006,752 bytes (−528). The original counts below stay pinned to the earlier commit. The tavern, chapel and scanned house retain their counts. No groups, lights or passes were added. Static solids, input hashes, cameras and route stops are unchanged.

## Measured CPU controls

The index is zero-based in the present plan. The check finds it itself: the first building of that kind and variant 0 whose doorway lets the player in, so a town that is planned anew moves the index and never fails the check as missing. Counts include the exterior doorway and all generated room batches. Group count is a batching diagnostic. Bytes in the manifest sum typed array payloads and exclude textures, allocation overhead and driver storage.

| Room | Index | Views | Round-trip samples | Triangles fallback → scans | Groups fallback → scans | Triangles in scan batch |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Tavern | 9 | 6 | 174 | 13,898 → 13,056 | 13 → 14 | 838 |
| Chapel | 1 | 5 | 220 | 9,080 → 9,080 | 11 → 11 | 0 |
| House | 15 | 5 | 154 | 10,769 → 10,243 | 13 → 14 | 918 |

The chapel selects no scanned replacements even with the pack available. Compare the **net** triangle change for the tavern (−842) and house (−526). The removed procedural pieces account for the difference from the scan batch size. The pack contained 15 mesh entries. Neither these deltas nor software rendering establish native frame cost.

## Reproduce the check

From the repository root with dependencies installed, run the following commands.

```bash
node --test test/room-review.test.js
npm run qa:interiors:check
```

The check imports the full map, generates the town and walks every leg in both directions in steps of at most 10 cm with the player motor. It uses terrain support and nearby static settlement colliders including furniture. Readiness is forced true. This leaves streaming, other collider providers, dynamic actors, actual frame pacing, door animation and visual occlusion for gameplay QA. The camera stops use canonical X/Z in metres, terrain support Y and yaw/pitch in radians. The plank surface is 5 cm above the building pad. A camera cut alone cannot demonstrate a successful walk.

A normal run writes `tmp/interior-review/marlne.json` and fails on drift. To inspect an intentional change without accepting it, run the following commands.

```bash
npm run qa:interiors:check -- --candidate
git diff --no-index docs/plans/interior-hybrid-gi/fixtures/marlne.json tmp/interior-review/marlne.json
```

Hash text with LF endings and binary assets byte for byte. Config hashes include the entire files. Inspect unrelated edits before attributing drift to rendering. The manifest checks structural data, solids and counts. An equal count can hide a shape or shading change. Save the candidate images and record the reason in the tracker before revising a control.

## Replay in a development session

Use a disposable session with `?qaVisual=1`. The loader replaces the active map. The following example positions the player for a single view after the editor has loaded. Repeat for other named cameras. Select the corresponding sky and weather separately and verify lighting has settled.

```js
const baseline = await fetch('/docs/plans/interior-hybrid-gi/fixtures/marlne.json').then(r => r.json());
const qa = window.__worldVisualQa;
await qa.loadStillmeadow(baseline.town.burgId);
const tavern = baseline.rooms.find(r => r.building.kind === 'tavern');
await qa.cut(tavern.cameras.room);
```

For matched captures use 1920 × 1080 at 1× pixel ratio. The manifest freezes the requested WebGPU settings and clear Highfield, overcast Highfield, Emberfall and Moonrise looks. Exposure values describe the fixed ACES control. Log the actual adapter, output transform, render scale, active post settings and exposure when comparing gameplay. Adaptive exposure, regional overrides and changing weather require separate captures. The street-facing wall still uses cards. Evaluate real sightlines only after P0.3.
