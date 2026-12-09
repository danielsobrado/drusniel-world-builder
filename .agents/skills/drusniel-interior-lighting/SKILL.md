---
name: drusniel-interior-lighting
description: "Settlement room interiors: baked light, contact occlusion, floors, materials and in-game room QA."
---

# drusniel-interior-lighting

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Grounding

Read: docs/settlement-rendering-2026-12-05.md (interiors); CLAUDE.md sections on spell VFX lights, `viewport*Texture` cost and the 60 FPS floor.

Inspect: src/editor/world/settlements/view/SettlementInteriorGeometry.js (addHouse); interior/InteriorBuilder.js; RoomPlan.js (pieces, `solid` boxes, lightsOf); RoomOcclusion.js; PlankFloor.js; InteriorMeshes.js (litMaterial, AMBIENT, DAY/NIGHT, flicker); RoomFurnitureMesh.js.

## How a room is lit today

Rooms are unlit MeshBasicNodeMaterial batches. All light is baked per vertex while the room is built: `fire` (RGB, hearth/candles/chandelier) and `sky` (door and window openings) from `RoomPlan.lightsOf`, with distance falloff and a wrap term; the shader adds AMBIENT, a fire flicker and day/night sky. Contact occlusion (`RoomOcclusion`) is multiplied into the vertex colour: room surfaces meeting each other, and surfaces facing a nearby `solid` piece. Nothing casts shadows and nothing bounces.

Rules that follow:

- Light, occlusion and wear are vertex data. A gradient needs vertices: `quad` cuts faces into 1.1 m cells; cut finer where a gradient must read (PlankFloor cuts boards into ≤0.5 m pieces with continuous UVs).
- Per-vertex callbacks run over the whole town (~8.7 M vertices for Cyvazin, ~670 rooms): no allocation inside them, skip terms past ~4 reaches, and time `settlementInteriorJob` with and without the change.
- New furniture that should ground itself needs a `solid` box in RoomPlan; occlusion and collision both read it.
- Texture direction: the timber set's grain runs along v. Give a quad's corners so a→b crosses the board/beam and a→d runs along it.
- Do not add scene lights for candles or fire (CLAUDE.md, spell VFX): bake them, or add uniforms. Do not sample `viewport*Texture` (SSAO, SSGI, SSR) without a build-time flag and a measured A/B; it is a whole-frame cost.

## Roadmap (from the Unreal-style review, reconciled with this code)

Done: board floors, wear and wall grime; baked contact occlusion. Next, cheapest first:

1. Contrast: lower AMBIENT and the light wrap, tighten falloff; check day and night, since the sky term carries daylight.
2. Window daylight: a sky light per window with a direction (facing term), so light falls in a patch on the floor instead of a glow.
3. Light occlusion by furniture: test light-to-vertex segments against `solid` boxes while baking (cheap rays against a dozen boxes).
4. Fire as a focal point: hearth glow geometry plus stronger, warmer near-field fire light; candles keep their emissive flame.
5. Interior exposure/grade profile, blended by the player's room, without pumping at windows (a rendering-volume pattern).
6. Only after measuring: probes, SSGI or VXGI behind flags, cached interior shadow maps, local reflections. Budget against the 60 FPS floor, not the proposal's 5 ms.

## In-game room QA

The town often never finishes revealing in a QA page, and other sessions' edits reload it. What works:

1. Hold Vite reloads in this tab only: `const {createHotContext}=await import('/@vite/client'); createHotContext('/__qa_hold__').on('vite:beforeFullReload', ()=>new Promise(()=>{}));` (Vite awaits the listeners before reloading). Reload the tab yourself to pick up your own edits, then hold again.
2. `__worldVisualQa.loadStillmeadow(18)` (fire and forget; it outlasts the tool timeout), then wait for `settlementView.sites` to hold the site.
3. Build the rooms yourself: import `SettlementInteriorGeometry.js` and run `settlementInteriorJob(site.plan)` to completion, then `createInteriorMeshes(arrays, site.surfaces)`.
4. Render them with a second `renderer.constructor({canvas})` on an overlay canvas, copying toneMapping, exposure and colour space, and a cloned camera. Place it from a building's `door.room` frame: local = (b.x + cos·x + sin·z, y, −(b.z − sin·x + cos·z)), floor at `b.pad + 0.05`, eye 1.6 m.
5. A/B by patching `InteriorBuilder.prototype` — but import the exact `?t=…` URL that `SettlementInteriorGeometry.js` itself imports (fetch its source to read it). A bare `/src/...` import is a different module instance once the file has changed since the server started, and the patch silently does nothing.

Compare the same building and camera before and after; send both frames side by side.

List changes, actual results, evidence and queued/blocked checks. Never claim unrun verification.
