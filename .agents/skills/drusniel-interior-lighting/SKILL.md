---
name: drusniel-interior-lighting
description: "Settlement room interiors: baked light, contact occlusion, floors, materials and in-game room QA."
---

# drusniel-interior-lighting

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Grounding

Read: docs/guides/settlements/settlement-rendering-2026-12-17.md (interiors); CLAUDE.md sections on spell VFX lights, `viewport*Texture` cost and the 60 FPS floor.

Inspect: src/editor/world/settlements/view/SettlementInteriorGeometry.js (addHouse); interior/InteriorBuilder.js; RoomPlan.js (pieces, `solid` boxes, lightsOf); RoomOcclusion.js; PlankFloor.js; InteriorMeshes.js (litMaterial, AMBIENT, DAY/NIGHT, flicker); RoomFurnitureMesh.js.

## How a room is lit today

Rooms are unlit MeshBasicNodeMaterial batches. All light is baked per vertex while the room is built: `fire` (RGB, hearth/candles/chandelier) and `sky` (door and window openings) from `RoomPlan.lightsOf`, with distance falloff and a wrap term; the shader adds AMBIENT, a fire flicker and day/night sky. Contact occlusion (`RoomOcclusion`) is multiplied into the vertex colour: room surfaces meeting each other, and surfaces facing a nearby `solid` piece. Furniture blocks light (`RoomShadow`). Bounced light is a fixed share (`WRAP`, `SHADOWED`) unless the opt-in traced bounce (`RoomBounce`, `config/qa/interior-bounce.yaml`) replaces it. How such rooms are lit per realm and building kind is rows in `config/interior-moods.yaml` (`RoomMood`), never a branch in code. Probe grids and directional vertex data were measured and rejected: see docs/plans/interior-hybrid-gi/fixtures/bounce/review-2026-12-16.md before proposing them again. Baked sun directions and a runtime light for the bounce of the sunlit patch were measured and rejected too: fixtures/sunlight/review-2026-12-16.md. Contia, the realm of mages, gets an exaggerated glow from that patch as an art effect: a row in `patchGlow` of `config/interior-moods.yaml` (`PatchGlow`), nowhere else.

Rules that follow:

- Lights end at `RANGE` radii. Before that, the 1/(1+(d/r)²) tail let a hearth light a whole 8 m room evenly, which is what made rooms flat. Raise a light's radius to reach further, never drop the window.

- Light, occlusion and wear are vertex data. A gradient needs vertices: `quad` cuts faces into 1.1 m cells; cut finer where a gradient must read (PlankFloor cuts boards into ≤0.5 m pieces with continuous UVs).
- Shadow tests are the expensive bake: town interiors went 4.6 s → 14.5 s until each light's blockers were chosen once, segment bounds rejected far boxes and faint lights (< 0.03) skipped the test (→ ~6 s).
- Per-vertex callbacks run over the whole town (~8.7 M vertices for Cyvazin, ~670 rooms): no allocation inside them, skip terms past ~4 reaches, and time `settlementInteriorJob` with and without the change.
- New furniture that should ground itself needs a `solid` box in RoomPlan; occlusion, shadows and collision all read it. A box spans floor to top: what stands inside it (books, casks) is not hidden by it, the floor under it is.
- Scanned props (`RoomProps`, CC0 Poly Haven): one pack, `public/assets/settlement-props/interior-props.glb`, fetched when the first town is adopted (the site's job waits on it) and copied into the room batches through `InteriorBuilder.mesh`, so a scan takes the baked light, occlusion and shadow like a procedural piece, under the one `props` material. Without the pack, rooms draw the procedural pieces. Add a scan in `scripts/interior-props-sources.config.mjs`, then `npm run fetch:interior-props` and `npm run build:interior-props` (`BLENDER_EXECUTABLE`), render the pack before using it (four scans were rejected as modern or broken), and measure the town's interior vertices with and without the pack: one town's rooms hold ~1,500 casks and 1.2 km of shelving, so budgets are 80–400 triangles, and the pack added 13 % (8.7 M → 9.8 M vertices, measured before shelves got more wares). Dark scans are lifted to a stored mean luma of 0.42, about what the tinted procedural timber comes to.
- Fire (`HearthFire`, `FireMaterials`): logs and coals use the `ember` material (lit like any surface, with heat glowing out of the world-noise `micro` cracks); flames are crossed cards (`InteriorBuilder.card`, UV 0..1, seed in `sky`) under the additive `flame` material, torn by the world-noise `sky` billow and wisp and faded when seen edge-on; sparks are 2.4 cm cards the `sparks` material lifts and recycles in the vertex stage. The noise is the shared world-noise texture the game already loads, so a fire costs no extra fetch; before it arrives the flames stand still and whole. On a bare QA page the noise's relative URL misses: fill `acquireWorldNoise().texture.image.data` from `/assets/textures/noise/world-noise.png` by hand.
- Texture direction: the timber set's grain runs along v. Give a quad's corners so a→b crosses the board/beam and a→d runs along it.
- Do not add scene lights for candles or fire (CLAUDE.md, spell VFX): bake them, or add uniforms. Do not sample `viewport*Texture` (SSAO, SSGI, SSR) without a build-time flag and a measured A/B; it is a whole-frame cost.

## Roadmap (from the Unreal-style review, reconciled with this code)

Done: board floors, wear and wall grime; baked contact occlusion; lower AMBIENT and wrap; openings throw directional daylight (`dir`, `focus`, `fill` on sky lights, `DAYLIGHT` in RoomPlan) that falls on the floor in front of the door and windows; furniture blocks light (`RoomShadow`: vertex-to-light segments against `solid` boxes, 20 % left as bounce); light falloff is windowed to zero at 2.5 radii (`RANGE`), so a fire lights its end of the room; the hearth has a hot firebox light plus a floor-pool light and a flickering glow on its sooted back. Next, cheapest first:

1. Windows sit above the side shelves in larger rooms, so their light lands on the shelves; consider moving shelves off window walls or windows off shelf walls.
2. Interior exposure/grade profile, blended by the player's room, without pumping at windows (a rendering-volume pattern).
3. Only after measuring: probes, SSGI or VXGI behind flags, cached interior shadow maps, local reflections. Budget against the 60 FPS floor, not the proposal's 5 ms.

## In-game room QA

The town often never finishes revealing in a QA page, and other sessions' edits reload it. What works:

1. Hold Vite reloads in this tab only: `const {createHotContext}=await import('/@vite/client'); createHotContext('/__qa_hold__').on('vite:beforeFullReload', ()=>new Promise(()=>{}));` (Vite awaits the listeners before reloading). Reload the tab yourself to pick up your own edits, then hold again.
2. `__worldVisualQa.loadStillmeadow(18)` (fire and forget; it outlasts the tool timeout), then wait for `settlementView.sites` to hold the site.
3. Build the rooms yourself: import `SettlementInteriorGeometry.js` and run `settlementInteriorJob(site.plan, pack)` to completion, then `createInteriorMeshes(arrays, { ...site.surfaces, props: pack.surface })`. `loadInteriorProps` caches the pack per module instance: after rebuilding the pack, import `RoomProps.js` with a fresh query and `fetch` the GLB with `cache: 'reload'`.
4. Render them with a second `renderer.constructor({canvas})` on an overlay canvas, copying toneMapping, exposure and colour space, and a cloned camera. Place it from a building's `door.room` frame: local = (b.x + cos·x + sin·z, y, −(b.z − sin·x + cos·z)), floor at `b.pad + 0.05`, eye 1.6 m.
5. A/B by patching `InteriorBuilder.prototype` — but import the exact `?t=…` URL that `SettlementInteriorGeometry.js` itself imports (fetch its source to read it). A bare `/src/...` import is a different module instance once the file has changed since the server started, and the patch silently does nothing.

Compare the same building and camera before and after, at noon and at night (`setLighting({hour})`; read `settlementDusk.value` back), and send the frames side by side. Look toward an opening, not only down the room.

List changes, actual results, evidence and queued/blocked checks. Never claim unrun verification.
