# Project status

What is built, what is switched on, what waits for a run and what is still to do. Updated 2026-12-30, from the code and
configuration on `main`.

This is the only place that tracks status. A plan or report describes the day in its file name; where one disagrees with
this page, this page is right. Whoever finishes, starts, switches or drops something updates its row here in the same
commit. Details stay in the linked document.

- [Switched off, and why](#switched-off-and-why)
- [On, waiting for a native run](#on-waiting-for-a-native-run)
- [In progress](#in-progress)
- [Not started](#not-started)
- [Built](#built)
- [Known defects](#known-defects)

"Item" means a numbered entry of the [long-run queue](queue/long-run-queue-2026-12-30.md). Those runs need the PC, so they
start only when the user says it is free.

## Switched off, and why

Since 2026-12-19 every candidate is on in `main` ahead of its native acceptance, by the user's decision. These are the
exceptions.

| Switch | File | Why it is off | What would turn it on |
|---|---|---|---|
| `r187.depthOnlyOcclusion` | `config/render-enhancements.yaml` | Preparing Hi-Z costs more than it saves ([measured](qa/three-r187/p2-occlusion-and-requests-2026-11-26.md)) | A cheaper prepare pass |
| `spatialPerformanceOverlay` | `config/render-enhancements.yaml` | A debug tool | Nothing: turn it on when needed |
| `worldPartition.hlod.horizonOcclusion` | `editor.config.yaml` | Hid half the distant proxies at the one town where it hides any, and saved no time (item 53) | Nothing, unless distant proxies grow costly |
| `vegetationResponse.features.V01` | `editor.config.yaml` | Failed its performance gate ([report](reports/vegetation/vegetation-response-2026-12-23.md)) | A cheaper version |
| `vegetationResponse.features.V06` | `editor.config.yaml` | Failed its performance gate twice: +1.4 ms GPU, +4.8 ms CPU p95 ([report](reports/vegetation/vegetation-response-2026-12-23.md)) | One precomputed exposure lookup in place of 12–16 texels a vertex |
| `vegetationResponse.features.V04` | `editor.config.yaml` | Failed its performance gate: GPU p50 +0.8 ms; look passes, impostors rebaked | A cheaper normal graph, then item 70's timing |
| `closeFoliage.hierarchy`, `.shrubDetail`, `.treeDetail` | `editor.config.yaml` | Their packs and atlas are not published ([report](reports/vegetation/close-foliage-2026-12-20.md)) | Item 71 |
| `worldPartition.hlod.options.publishedHandoff` | `editor.config.yaml` | Drew flat green slabs in place of near forest | A fix, then item 64 |
| `renderer.gpuOcclusion` | `editor.config.yaml` | Terrain hides almost nothing at scatter range ([measured](guides/rendering/precomputed-visibility-2026-12-02.md)) | A new measurement that says otherwise |
| `lighting.spatialGroundBounce` | `config/settlement-visual-quality.yaml` | Not accepted yet ([report](reports/settlements/settlement-spatial-lighting-2026-12-04.md)) | Its native comparison |
| `offshoreFft.mesh.shortWaveGeometry` | `config/water-visual.yaml` | The CPU water query would disagree with the drawn surface ([guide](guides/water/offshore-fft-ocean-2026-11-22.md)) | A matching CPU query |
| Interior rooms by cell, traced bounce | None: `qa.setInteriorStreaming` only | A prototype the game does not use yet; about twice as fast to load on 2026-12-24, but doors opened on black, so it stays off ([tracker](plans/interior-hybrid-gi/implementation-tracker-2026-12-19.md)) | Items 56–58 |
| `postProcessing.ssr`, `.depthOfField`, `.vignette`, `.grain` | `editor.config.yaml` | Optional effects ([guide](guides/rendering/post-processing-2026-09-28.md)) | A decision about the look |

## On, waiting for a native run

Built and switched on. The run decides whether each stays on.

| Work | Item | Details |
|---|---|---|
| Vegetation response, V02, V03, V05 and V07–V09 | 68, done | V06 is off on performance; V02's CPU bursts are fixed. The remaining set meets the GPU limits; CPU, frame and hitch limits fail but identical builds fail them too, and the user accepted the set on 2026-12-22. V04 failed and stays off. The 24-pose release run passed 23 of 24; V02 puts the wetland rain view just over its limit (0.802, limit 0.80). The user accepted that on 2026-12-23, which closes V10. [Report](reports/vegetation/vegetation-response-2026-12-23.md), [plan](plans/vegetation/vegetation-lighting-and-motion-2026-12-30.md) |
| Surface character: moss, lichen, dirt and wear | 77, paused | Trunk moss now fades and breaks into tufts, different on every tree (round 8, one view polished); the far-tree images still carry the older, stronger moss and need a rebake. Next: polish 2 or 3 more views, then the standard poses and timing. Bush stems and roofs still score 3 of 5. [Guide](guides/rendering/surface-coatings-2026-12-23.md) |
| Close foliage tone, edge and optics | 71 | [Report](reports/vegetation/close-foliage-2026-12-20.md), [plan](plans/vegetation/close-foliage-geometry-and-lighting-2026-12-19.md) |
| Procedural craftsmanship in towns | 72 | [Report](reports/settlements/procedural-craftsmanship-2026-12-20.md) |
| Town loading and street look: real houses in place of flat stand-ins, daub infill, graded moss, soft earth edges, rounder setts | None yet | Checked on the RTX 5050 in Hatham on 2026-12-23: a street at noon and in rain, the market square at noon and dusk. Timed A/B: about 9 % fewer FPS than before (37 against 41), longest frame 142–283 ms against 403–478 ms; the old version left scenery undrawn, so the scenes differ. The user kept it on 2026-12-23; standing still both versions take the same time, so the cost is scenery streamed and drawn on the way. Since 2026-12-24 open doors show the room behind them (no change in median frame at two spots, in 6 ms steps), walls, rooms and town ground in shade are lit as daytime, moss is thinner, panes mirror the sky, log grain runs along the log and log houses are bedded in lime. Shops have planked counters, more goods and a candle that lights the room. Looked at in Lonsnesber and Marlne. A blind review of the lighting step gave its shop 5/10 (4 before); the glass, log and lime fixes came after it. The square's cracked-looking slate gave way to old flags, and awnings to a finer weave. Banks are no longer blue, paving ends in soil, wood is weathered, doors light the ground at night and stalls carry goods. A fifth blind review gave the tavern at dusk 6, the shop front 5.5 (5 at night), the shop's inside 5, a market stall 4.5 and the square's edge 3.5; earth now runs from the houses to the streets, flags are smaller and panes glow unevenly. A sixth review, after laying paving on the terrain's own triangles, darker soil at its rims and trade devices on signs, gave the edge 4, the stall 5 and an elven town's bakery 4.5; since then moss grows in thin patches, paving breaks up raggedly, panes calm by day and candlelit by night; a seventh review still gave about 5 (edge 4, shop front 5.5, night 5.5, tavern 6, chapel 4.5 before its carpets were straightened), so the next gains need larger work: ground, daylight, people; the elven town now loads without losing the device. Since 2026-12-24 Lonsnesber's steep square is a trial of terraces with walls, steps and stalls in rows (about 1 ms a frame, same loading time, no house moved); other steep squares are still one tilted plane until the user has judged it. An eighth blind review, not told which was newer, took the terraces from above (6 against 4.5) and at the stairs (5.5 against 5) and refused them on the upper walk for its smooth stone, which is now laid in separate flags; a ninth gave the terraces 4 to 5.5 (stretched grain and dark spikes, fixed since; daylight, toy-like people and plain stalls remain). Raised doors can be walked into: the player was stopped by the doorsteps of 20 of 23 such houses in Lonsnesber. Still open: few people about, a doorway showing the stand-in's wall for seconds after arriving. Open: in the 59–219 s it takes to load all of Hatham with loading held, the laptop's processor speed decides most (it halves after about two minutes of load); rooms now get a quarter of the time while loading, which took the slow state from about 217 to 192 s (old version there: 208 s), a run on the Intel GPU that hung before the load was fenced, then the standard poses and timing. [Guide](guides/settlements/settlement-rendering-2026-12-30.md) |
| Castle stone: town walls, gates, towers and keeps laid without holes, aged and mossier | None yet | Seen in the game at Cyvazin's gate on 2026-12-25; not timed: a gate has 18 % more triangles, a tower 20 %. [Guide](guides/settlements/settlement-rendering-2026-12-30.md) |
| Hewn dressings: big uneven corner stones, jambs, arches, lintels and sills on castles and stone houses | None yet | Cyvazin's gate seen in the game on 2026-12-25, houses, keep and hall on a test page; not timed: a stone house has about 10 to 17 % more triangles, a keep 21 %, a gate 7 %, the hall 2.4 times as many (23,000). [Guide](guides/settlements/settlement-rendering-2026-12-30.md) |
| House dressings: plastered houses with timber frames, stone corners, or stone corners, openings and floor courses, mixed in every town by region | None yet | All six region styles seen on a test page on 2026-12-26, not in the game; not timed. Taverns, smithies, warehouses and market halls stay timber, log-built towns stay log. [Guide](guides/settlements/settlement-rendering-2026-12-30.md) |
| Baked settlement surfaces: brick, setts, gravel, Elenoria and Umbra'kor paving | 78 | [Guide](guides/settlements/settlement-rendering-2026-12-30.md) |
| House timber grain, plain-tile and shingle roofs | 80 | [Guide](guides/settlements/settlement-rendering-2026-12-30.md) |
| Leaf litter and calmer moss on woodland floors | 81 | [Guide](guides/rendering/terrain-surface-bake-2026-12-22.md) |
| Baked ground detail and snow grain | 79 | [Guide](guides/rendering/terrain-surface-bake-2026-12-22.md) |
| Visual realism: town materials (cost measured 2026-12-24: none; look not seen) | 75 | [Ledger](reports/world/visual-realism-2026-12-20.md) |
| Parallax mountain horizon | Local QA pending | [P0–P4](plans/rendering/parallax-mountain-lighting-2026-12-30.md) implemented. High selected for local evaluation, original and balanced available. Check fog, origin blends, snow, cloud shade, reflection alignment and native cost on both backends. [Comparison and switches](guides/rendering/parallax-horizon-2026-12-30.md) |
| Regional HLOD and far vistas (vistas cost under 0.1 ms, 2026-12-24; stills not seen) | 63, 64 | [Report](reports/settlements/regional-hlod-2026-12-25.md), [plan](plans/rendering/hlod-architecture-and-phased-plan-2026-12-08.md) |
| Umbra'kor cities (walked 2026-12-24; `E` at a town's gate works since then, 9 to 16 s to get in on a free graphics card), ruins and towers (three seen from outside, 2026-12-25); crystals, fungi and fronds redrawn 2026-12-25 with materials of their own (`crystal`, `fungus`), seen in all four factions' cities, not timed | 59, 62, 65 | [Carved city](plans/settlements/umbrakor-carved-city-2026-12-17.md), [region peoples](guides/world/region-peoples-2026-12-30.md) |
| Stonehold skylit holds (walked 2026-12-24; 18 to 60 s to get in from a town; the memory large towns take was cut on 2026-12-25) | 66 | [Guide](guides/settlements/skylit-holds-2026-12-17.md) |
| Grown buildings, in Sellean only | 61 | [Guide](guides/settlements/grown-buildings-2026-12-17.md) |
| Placement rules | 60 | [Guide](guides/settlements/placement-rules-2026-12-26.md) |
| People, wildlife and bandit camps (one den and one camp seen from outside, 2026-12-25) | 67 | [People](guides/gameplay/mock-people-2026-12-18.md), [wildlife](guides/gameplay/wildlife-and-bandits-2026-12-30.md) |
| Ground plants, debris, shore and water plants culled to the view, each plant on its own | 83 | [Guide](guides/vegetation/ground-detail-drawing-2026-12-25.md) |
| Simpler versions of code-made ground plants and debris, chosen by pixel error | 84 | [Guide](guides/vegetation/ground-detail-drawing-2026-12-25.md) |
| Mountain road cuttings and far terrain colour | 54, 55 | [Queue](queue/long-run-queue-2026-12-30.md) |
| Fix for the instanced morph crash | 74 | [Queue](queue/long-run-queue-2026-12-30.md) |
| Ocean P3 and P4 (P0–P2 passed on the RTX 5050; all candidates on cost nothing at the coast, 2026-12-25) | Own queue | [Ocean TODO](queue/ocean-gpu-acceptance-todo-2026-12-25.md) |
| Shared environment GPU work, P3 onwards | Own queue | All candidates on against off, 2026-12-25: a third faster in a town, equal at the coast. P0 and P1 passed on the CPU. P2, impostor compaction, was correct but 15–25% slower, so it was rejected. [TODO](queue/shared-gpu-environment-acceptance-todo-2026-12-25.md), [run order](queue/shared-gpu-environment-run-queue-2026-12-18.md), [plan](plans/rendering/shared-gpu-environment-optimization-2026-12-13.md) |
| Particle orientation, settlement materials, shared air motion | Own report | [Tranche 12](reports/critical-path/critical-path-review-tranche-12-p0-2026-12-14.md) |
| Settlement work of December 3 and 4 | None yet | [Integration](reports/settlements/settlement-integration-2026-12-03.md), [skyline](reports/settlements/settlement-skyline-architecture-2026-12-04.md), [trades](reports/settlements/settlement-trade-architecture-2026-12-03.md) |

Also waiting: items 5, 40–42, 44–49, 53, 69, 73 and 76. Items 7, 10, 15 and 20–22 ran but left a question open. Two entries are
numbered 46.

## In progress

| Programme | Done | Still to do |
|---|---|---|
| [Visual realism](plans/visual-realism/00-start-2026-12-20.md) | Contracts and material recipes; town materials reach the screen | Terrain receiver; binding of weathering, light, relief, optics and effects; one failing energy check in P8. [Ledger](reports/world/visual-realism-2026-12-20.md) |
| [Interior lighting](plans/interior-hybrid-gi/README.md) | Prototypes of room streaming and traced bounce, not used by the game | Phases 0, 1, 3 and 4 open, 2 and 5 partial, 6 and 7 planned. [Tracker](plans/interior-hybrid-gi/implementation-tracker-2026-12-19.md) |
| [LOD transitions](plans/lod-transitions/00-baseline-2026-12-22.md) | Baseline accepted; building transitions; phase 1 passed its native A/B and is on since 2026-12-24 ([evidence](qa/lod-transitions/phase-01/README.md)) | Phases [2](plans/lod-transitions/02-replacement-readiness-and-gpu-residency-2026-11-30.md), [3](plans/lod-transitions/03-transition-admission-and-budgeting-2026-11-30.md), [4](plans/lod-transitions/04-dither-noise-and-coverage-2026-11-30.md) and [5](plans/lod-transitions/05-spatial-bands-and-staggering-2026-11-30.md), starting with 2: phase 1 no longer blocks them |
| [Settlement visual quality](plans/settlements/aaa-settlement-visual-quality-plan-2026-12-03.md) | P0 | P4, P5, P9 and P10 open; P1–P3 and P6–P8 partial |
| [Foliage LOD and shadows](plans/vegetation/foliage-lod-and-shadow-roadmap-2026-12-01.md) | Lighting calibration | Proxy fidelity; leaf shadows apart from building shadows |
| [Pass-specific rendering](plans/pass-specific-rendering/README.md) | Audit and first slice | Item 7 was inconclusive |
| [Performance](plans/performance/performance-plan-2026-12-25.md) | Phase 0: cost counters by ground-detail layer, and QA switches for debris, shore, aquatic and town. Phase 1: plants culled to the view, simpler versions by pixel error. Phase 4a: the cache saves refused pages later instead of dropping them. Phase 2: the horizon culler and cluster heights left the main thread | Timed 2026-12-25: GPU p50 forest 18 → 13.6 ms, town 23.6 → 20.4, coast 8.2 → 6.1. Next: street occlusion (8–10 ms in a town test), simpler versions of authored plants, less processor work a frame at the coast, which moves at 73 FPS instead of 84 (item 83), the walking look (items 83 and 84); then phases 3, 4b, 5 and 4c |
| [Movement memory](plans/memory-optimization/movement-memory-retention-plan-2026-12-02.md) | Root leak fixed; after a visit, large towns leave Windows 1.4 to 5.2 GB more memory (2026-12-25, [item 66](queue/long-run-queue-2026-12-30.md)) | Native A/B, stress matrix and WebGL soak; two disposal sites. [Wider plan](plans/memory-optimization/memory-optimization-plan-2026-12-01.md) |
| [Three.js r187](plans/rendering/three-r187-improvement-roadmap-2026-11-26.md) | Running on r187; PRs 03, 04 and 06 measured, not promoted | The remaining candidates are fixtures only |
| [Wall builder](plans/tiny-glade-wall-builder/README.md) | Phases 1–10 | [Phase 11](plans/tiny-glade-wall-builder/phase-11-look-feel-and-usability-2026-10-02.md) and the [fidelity ledger](plans/tiny-glade-wall-builder/full-fidelity-improvements-2026-10-02.md) |
| [Medieval construction](plans/procedural-medieval-construction/README.md) | Workshop, free-form roofs, masonry LOD 0–2 | GPU construction renderer; damage and gameplay |
| [Workshop geometry](plans/workshop/workshop-geometry-framework-plan-2026-08-19.md) | Phases 1–5, by the plan's own record | Later milestones |
| [Procedural House Lab](https://github.com/danielsobrado/drusniel-procedural-houses) | The house workshop and the wall builder as a library with an app of its own, in its own repository; V0.2 has rooms to walk in, indoor sunbeams, ground contact and copies drawn together; since then furnished by use and region, two looks and a textured GLB (2026-12-26). Its own roadmap tracks the rest. `.mcp.json` here offers its `house-lab` tools for pictures and timing, when that repository lies beside this one | Since 2026-12-30 the towns' houses come from the library. The workshop, castles and props still use the copies in `src/editor/workshop` and `src/editor/construction` |
| [House styles and faster towns](plans/libraries/lab-integration-house-styles-and-towns-2026-12-30.md) | PR 24a: the House library takes the game's `dressing` and stands stone-cornered houses straight. `npm run export:house-style-recipes` writes the 308 pooled recipes it is tested against. PR 28a: `npm run bake:settlement-surfaces`, its 24 pictures (2.76 MB) and the test for stale files. PR 28b: the game loads those files and bakes only where one is missing (`bakedSurfaces` in `config/labs.yaml`). PRs 24b to 24d: the library lays our stone corners, openings and courses, and has a level for the street. PR 29: meshes counted, weighed and timed, a median town is 488 MiB in memory, 93 MiB packed and compressed, and 10.8 s of building on the PC; the first town bakes surfaces for about 4 s, the next for 0.7 (item 89) ([report](reports/settlements/settlement-mesh-and-surface-cost-2026-12-30.md)) | Looks and arrival with the surface files: item 93. More reads at once (PR 30, the rest is in). PR 31 waits for item 92: item 89 does not show that meshes hold arrival up |
| [Procedural NPC Lab](https://github.com/danielsobrado/drusniel-npcs) | People of six races and 63 trades and eleven animals and monsters made in code, with movement, seven expressions, crowds (drawn as pictures from 45 m on) and packed GLB export, as a library with an app of its own, in its own repository (2026-12-26). `.mcp.json` here offers its `npc-lab` tools for pictures, when that repository lies beside this one | [Generated residents](guides/gameplay/library-people-2026-12-30.md) enabled in eligible towns with 20 movements on library `e2d7e87`, which now makes their recipes from the town's casting; bodies are kept between visits, and people nearer than 45 m have bodies again on cards with eight vertex buffers, which refused them from 2026-12-28 on (2026-12-30, to see on the PC: item 87, scenes to repeat: item 91 of the [queue](queue/long-run-queue-2026-12-30.md)), with reviewed portrait UVs, procedural materials by default and opt-in `libraryPeople.materialMode` previews for `reduced` and `hybrid`. Orcs and goblins use revision 3, other races use revision 2. Set `libraryPeople.anatomy` to `[]` to roll back the head preview. Named residents, guard practice and fallback tested in code. Native visual and performance checks across towns remain open. The Hatleham timings from item 86 cover the earlier version. |
| [Lab integration](plans/libraries/lab-integration-plan-2026-12-30.md) | One way to every lab: `src/labs/` holds the [contract](plans/libraries/lab-integration-plumbing-2026-12-30.md) and the adapters for stones, textures and people, and `test/labs-contract.test.js` fails on an import of a lab anywhere else. PR 23: town meshes are built by threads that all labs share and kept in the derived cache, on (`config/labs.yaml`, off with `?labCache=0`). In Node a second visit takes every mesh from the cache, bit for bit, for the 40 largest towns and 55 others; the largest needs 147 MiB of 192. After two towns the first is usually built anew (2026-12-30). PR 11: town houses are the House Lab's (`townHouses` in `config/labs.yaml`), compared with ours for all 154 recipes in Node and by eye in software. PR 17: outcrops in frontier and mountain towns are rock packs of the Stone Lab (`rockPacks`). PR 12: drawn walls come from the library (`walls`), equal to ours in every style. PR 9: the library's three wall fixes are here: raising a wall moves no stone far away, and steep tops climb in whole blocks | Times in the game, and storage in a real browser: item 92 of the [queue](queue/long-run-queue-2026-12-30.md). Looks and cost of the houses: item 95, of the outcrops: item 96, of the grown trees: item 97, edits of walls: item 98. Then the copies go (PR 13), two weeks after items 95 and 98 |
| [Procedural Stone Lab](https://github.com/danielsobrado/drusniel-procedural-stones) | Makes the loose stones of towns, 23 shapes, pinned by its full commit. The settlement worker makes them, each shape once, so none is made in a frame, and `test/labs-contract.test.js` fails when a new version changes one (2026-12-30). `test/lab-packages.test.js` tells a broken lab from a broken game | Frame times on the way into a town: item 90 of the [queue](queue/long-run-queue-2026-12-30.md). Then rock packs, by [its track](plans/libraries/lab-integration-stones-2026-12-30.md) |
| [Procedural Texture Lab](https://github.com/danielsobrado/drusniel-procedural-textures) | Makes the generated town surfaces, shipped as files, and one layered recipe on the GPU, pinned by its full commit | [Its track](plans/libraries/lab-integration-textures-2026-12-30.md): one three.js and the newer version are in (30 December); item 93 looks at the towns. Layers for coats are optional and wait for one material tried by hand |
| [Procedural Valleys](https://github.com/danielsobrado/drusniel-procedural-valleys) | A library of trees and plants in its own repository. Since 30 December six of its oaks, beeches and maples stand in the temperate deciduous forest (`valleysBiomes` in `config/labs.yaml`), grown when the assets are built | Looks and cost: item 97 of the [queue](queue/long-run-queue-2026-12-30.md). Then further biomes, by [its track](plans/libraries/lab-integration-valleys-2026-12-30.md) |
| [Population Simulator](https://github.com/danielsobrado/drusniel-population-simulator) | The World Simulator as a TypeScript library that runs in the browser without a server, with the same history from the same seed, plus plots and conspiracies, rumours to follow and moments to compare. Its Lab shows the towns of Ilondar with the house, NPC, valley and stone libraries | The game's World Simulator since 30 December: it runs in the page while one sleeps, is saved there, and writes `public/world-sim/` ([sleep](guides/gameplay/sleep-and-simulation-2026-12-30.md)). `backend: http` in `config/sleep.yaml` goes back to `world-simulator/`. The marriage that stopped the game's scenario on day 780 is mended in both: ten seeds ran for 3,600 days. To check: times on the desktop, item 94 of the [queue](queue/long-run-queue-2026-12-30.md). Rules change only in the library: Python's are frozen since 30 December |
| [RPG HUD](plans/gameplay/drusniel-rpg-hud-design-system-2026-11-27.md) | Phases 1–8 under way, by the plan's own record | Phases 9–18 |
| [Coherence polish](plans/world/coherence-polish-plan-2026-11-11.md) | Part of the stages | Several stages; check each against the code first |
| [Shore quality](plans/water/water-shore-quality-review-2026-10-19.md) | Review | River-bank scallops, shore composition, highlights, crown values, motion |
| [New location assets](reports/world/new-assets-visual-2026-12-20.md) | Assets placed | Before and after captures |

## Not started

| Plan | Note |
|---|---|
| [Visual cohesion across the Labs](plans/libraries/lab-integration-visual-cohesion-2026-12-30.md) | PRs 32–40 planned. Start with item 97, then compare House grove crowns and grass independently. Realistic and Drusniel finishes, window depth, ground contact, proxies, focus and the editor dock each have a separate [blind comparison](plans/libraries/lab-integration-visual-gauntlet-2026-12-30.md). No new renderer changes or native results from this plan |
| Ponlai PRs [A](plans/ponlai/ponlai-pr-a-render-foundation-2026-11-20.md), [B](plans/ponlai/ponlai-pr-b-deterministic-render-qa-2026-11-20.md), [C](plans/ponlai/ponlai-pr-c-hdr-histogram-auto-exposure-2026-11-20.md), [D](plans/ponlai/ponlai-pr-d-local-tone-purkinje-2026-11-20.md), [E](plans/ponlai/ponlai-pr-e-atmosphere-environment-lighting-2026-11-20.md), [F](plans/ponlai/ponlai-pr-f-streamed-ambient-sh-probes-2026-11-20.md), [G](plans/ponlai/ponlai-pr-g-ground-bounce-ambient-relighting-2026-11-21.md) and [H](plans/ponlai/ponlai-pr-h-volumetric-clouds-and-shadows-2026-11-21.md) | Specifications only. PR I, the ocean, is built |
| [Rust and Bevy migration](plans/rust-bevy/rust-bevy-incremental-migration-2026-11-22.md) | No Rust code in the repository |
| [Place identity](plans/world/place-identity-world-differentiation-plan-2026-10-05.md) | Proposed; region peoples and city kits cover part of it |

## Built

The guide says how each one works now. A plan is linked only where it is still the design record.

| Area | What | Where to read |
|---|---|---|
| World | Biomes and looks | [Adding a biome](guides/world/adding-a-biome-2026-12-05.md), [looks](guides/world/biome-looks-2026-11-11.md) |
| World | Mountains and compressed world scale | [Mountains](guides/world/mountain-morphology-2026-12-03.md), [scale](plans/world/world-scale-assessment-2026-12-02.md) |
| World | Mines, cities below ground, holds and ice sites | [Design record](plans/world/instanced-underground-and-ice-locations-master-plan-2026-12-22.md), [ice](guides/world/frostgard-ice-environments-2026-11-14.md) |
| World | Shared surface context, PRs 0–9 | [Roadmap](plans/rendering/world-surface-context-architecture-roadmap-2026-11-28.md) |
| Gameplay | Music by place, time of day and fight (not yet listened to in the game) | [Guide](guides/gameplay/music-2026-12-24.md) |
| World | Animal calls and ambient sound by biome and weather, in turns (not yet listened to in the game) | [Guide](guides/world/biome-calls-2026-12-24.md) |
| Weather | Storms, snow, sand and wetness | [Storms](plans/weather/storm-weather-plan-2026-12-22.md), [snow](plans/weather/storm-snow-field-2026-11-21.md), [sand](plans/weather/desert-sand-field-2026-11-22.md), [wetness](plans/weather/wetness-field-2026-11-22.md) |
| Water | Offshore FFT ocean, breakers and caustics | [Ocean](guides/water/offshore-fft-ocean-2026-11-22.md), [water domains](guides/water/water-domain-contract-2026-10-17.md) |
| Rendering | Lighting, coats, post-processing, precache | [Lighting](guides/rendering/lighting-atmosphere-2026-11-01.md), [coats](guides/rendering/surface-coatings-2026-12-23.md), [baked ground and snow](guides/rendering/terrain-surface-bake-2026-12-22.md), [post-processing](guides/rendering/post-processing-2026-09-28.md), [precache](guides/rendering/pipeline-precache-2026-12-25.md) |
| Rendering | Frame budgets and admission | [Reports](reports/frame-budget) |
| Rendering | Derived data cache | [Plan](plans/performance/derived-data-cache-plan-2026-12-08.md) |
| Vegetation | Foliage lighting | [Guide](guides/vegetation/foliage-lighting-2026-12-01.md) |
| Settlements | Towns, doors and windows, city kits | [Towns](guides/settlements/settlement-rendering-2026-12-30.md), [openings](guides/settlements/opening-rules-2026-12-17.md), [kits](guides/workshop/workshop-city-kits-2026-11-15.md) |
| Gameplay | Player entry, combat, spells, collision | [Entry](guides/gameplay/player-entry-2026-12-18.md), [combat](guides/gameplay/combat-2026-12-30.md), [spells](guides/gameplay/spell-vfx-2026-11-03.md), [collision](guides/gameplay/prop-collision-architecture-2026-07-27.md) |
| Gameplay | Inventory | [Plan](plans/gameplay/inventory-system-plan-2026-07-27.md); the [icon art](plans/gameplay/inventory-ui-asset-prompts-2026-07-27.md) is optional |
| Simulation | World Simulator, its residents and sleep | [Simulator](../world-simulator/README.md), [residents](guides/gameplay/world-sim-residents-2026-12-18.md), [sleep](guides/gameplay/sleep-and-simulation-2026-12-30.md) |
| Assets | Registry and startup | [Registry](guides/assets/asset-registry-2026-12-20.md), [startup](guides/assets/asset-startup-and-variant-residency-2026-07-27.md) |

The first simulation library, `src/sim`, is still in the repository, but only a QA script uses it. The World Simulator
took over its job.

## Known defects

| Defect | Where |
|---|---|
| The people library's crowd (`npc-crowd`) and its `ShadowMaterial` asked for 9 vertex buffers where WebGPU allows 8, and failed on the RTX 4080 in Hatleham and Goriedbad. Mended in library `e2d7e87` and pinned (2026-12-30); not seen on the card yet | Item 87 |
| Two of Ilondar's 502 towns, Khuzd and Ellenemyuet, have no place in the world: no land lies within 5 km of their map points. The other 34 that were missing were brought back on 2026-12-25; six of them have been seen in the game | Item 60 |
| Leaving an underground city after a reload takes 36 to 120 s, against 4.5 to 10 s without one: the surface is loaded only on the way out. Loading it while the player is inside (`backgroundSurfaceLoad`) brings that to about 5 s but makes the city stutter meanwhile, so it is off | Item 59 |
| A save inside a city does not say which world it belongs to: open another world and the player is put back in that city, and comes out wherever its gate would be, in the Demo World at sea | Item 59 |
| After several camera cuts in a row, the grass blades never appear | Item 77 |
| `npm run qa:postprocessing:browser` needs a new run on the current Three.js revision | [Guide](guides/rendering/post-processing-2026-09-28.md) |
