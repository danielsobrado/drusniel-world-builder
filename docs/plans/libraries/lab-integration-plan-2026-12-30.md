# Integrating the Drusniel labs into the world builder

Plan written 30 Dec 2026 from a read-only review of each lab repository’s default branch.

## Summary

The world builder already treats six repositories as its “labs”: Stones, Houses, Textures, Valleys, NPCs and the Population Simulator. They are listed together in the world builder README. Three of them are already wired in as pinned GitHub dependencies (Stones, Textures, NPCs), but each is used only in a narrow slice. Two exist twice: the House Lab’s kernel is a fork of the world builder’s own workshop and construction code, and the Population Simulator is a TypeScript port of the in-repo Python World Simulator. Valleys is not used at all, and the world builder has about 83k lines of its own vegetation code in the same area.

The recommended order is:

1. Fix the shared dependency plumbing once (pins, lock file, Vite worker config, install-time builds).
2. Bring Stones and Textures up to date and widen their use (low risk).
3. Finish the NPC integration and switch to the library’s own resident mapping.
4. Make the House Lab the single source of building and wall generation, after first bringing its fixes back into the world builder.
5. Put the Population Simulator behind the existing WorldSimulatorClient as a local back end, keeping the Python service as a fallback.
6. Spike Valleys as a generator feeding the world builder’s existing vegetation renderer, behind a flag, last.

Tracks 4 and 5 are independent and can run side by side. Valleys goes last because it touches the most performance-gated systems.

## Which repositories this covers

| Repository | Package | Status in the world builder |
| --- | --- | --- |
| drusniel-procedural-stones | @drusniel/procedural-stone 0.1.0-beta.2 (MIT) | Pinned at 94a51a3 (resolves as beta.1). Only `generateStone` is used, for settlement stones |
| drusniel-procedural-textures | procedural-texture-lab 0.4.0 (Apache-2.0) | Pinned at b3cea5e (0.4.0). Used for town surface bakes and .ptl.json recipes |
| drusniel-npcs | @drusniel/procedural-npc 0.1.0-beta.1 (MIT) | Pinned at 35ae819, which is the library’s current head. Drives generated residents in towns |
| drusniel-procedural-houses | @drusniel/procedural-house 0.2.0-beta.1 (MIT) | Not a dependency. Its kernel duplicates src/editor/workshop and src/editor/construction |
| drusniel-population-simulator | @drusniel/population-simulator 0.1.0-beta.0 (MIT) | Not a dependency. Duplicates world-simulator/ (Python) |
| drusniel-procedural-valleys | @drusniel/procedural-valleys 0.6.2-beta.0 (MIT) | Not a dependency. Overlaps src/editor/stylized (forest, meadow, flora, LOD) |

Repositories with “lab” in the name that this plan leaves out:

- **procedural-stone-lab-private** and **procedural-texture-lab-private**: older snapshots (last commits 26 and 30 Aug 2026) of the public Stones and Textures repos, at earlier versions. Nothing depends on them. Archive them rather than integrate them.
- **image-lab**: an image-to-3D and Gaussian splat research lab for an educational video project. It has no world builder use case today.
- **Seamless-AI-Tileset-Lab**: a browser tileset cleanup pipeline for 2D atlases. Not relevant to a 3D world.
- **waterfall-lab**: a WebGPU waterfall study (three 0.185.1, TSL, compute ripples, GPU mist). It is not a library, but its shaders could be ported into the world builder’s water work later. Treat it as a reference, not a dependency.

## Phase 0: shared plumbing (one PR)

Every lab installs the same way: a `github:owner/repo#sha` dependency whose `prepare` script builds the library with TypeScript 7 and Vite 8 at install time. Fix these once before any lab moves.

- **Pin full commit hashes** in package.json, not short ones, so installs are reproducible.
- **Lock file uses SSH URLs** (`git+ssh://git@github.com/...`). Any CI or fresh machine without SSH keys fails to install. Switch to HTTPS resolution (or `git config url."https://github.com/".insteadOf`), and regenerate the lock.
- **Install-time builds** make every `npm install` slow and fragile. Short term: cache node\_modules in CI. Longer term: publish each lab to npm (Stones already has a `release:npm` script and Textures stages an `@drusniel/ptl-runtime` package) or attach built tarballs to GitHub releases.
- **One three.js copy.** The world builder pins three 0.187.0, aliases `three` to `three/webgpu` and dedupes it. Textures lists three as a hard dependency, which only collapses because the versions match exactly. Ask Textures to make three a peer (or switch to the staged `@drusniel/ptl-runtime`, which already declares three as a peer) before the next three bump.
- **Vite worker config.** Only the NPC library is in `optimizeDeps.include` today. Each lab whose worker is created with `new URL('<pkg>/worker', import.meta.url)` needs an entry, either included (as the world builder does for NPCs) or excluded (as the Population Simulator’s lab does for all of them). Pick one rule for all labs and test it in a production build.
- **A labs smoke test** under test/: import each lab’s root entry in node and call one pure function (generateStone, generateHouse, generateTree, resolveNpc, a simulator step). This catches a broken install before anything else does.
- **Third-party notices.** Stones and Textures are already listed. Add Houses, Valleys, NPCs and the Population Simulator as they arrive. The House Lab’s kernel was taken from world builder code (CC BY-NC-ND) and published as MIT; you own both, so just confirm that was intended.
- **Status ledger.** Add one row per lab to docs/status.md and keep the pinned commit in it.

## Stones

**What it gives.** Boulders, cliffs, spires, formations and rock scenes; packs with LOD levels and collision proxies (`stone-pack` bin, `./pack`), a WebGPU node material for packs, collision helpers and a mining module.

**Where it fits.** Today only settlement stones (src/editor/world/settlements/view/SettlementStoneMesh.js and SettlementStones.js). All other rocks are the world builder’s own: StylizedRockView, rock HLOD, RockManifestStore and the donor rock assets.

**How.** Keep it as a dependency. Bump the pin, then grow its use.

1. Bump to the current head (da48d43). Re-run test/settlement-rendering.test.js and compare stone fingerprints, because the library’s versioning notes say shapes can change between versions. If saved placements depend on shape, record the old version in the save or accept the change.
2. Move stone generation off the main thread with `./worker` (the RockBuilder falls back to the main thread if the worker fails, which is safe).
3. Try packs for settlement stones: route pack levels into the world builder’s HLOD, use the pack key as a cache key and the pack collision as the collision proxy. The library’s docs/packs.md has a section written for the world builder.
4. Later, evaluate packs as a replacement for the donor rock assets and rock HLOD, behind a flag, through the existing rock QA.

**Watch for.** `./three` is WebGL-only; use the core plus `./webgpu`. The library is developed and tested against three 0.185, while the world builder runs 0.187. Rapier is an optional peer and only matters if `./mining/physics` is used.

## Textures

**What it gives.** Layered procedural materials with PBR export: a runtime (`ProceduralMaterial`, recipes, surface graphs), `./surface` (SurfaceBaker, 98 surface presets) and `./layers` (14 dressing layers such as moss, damp and snow).

**Where it fits.** Town surface bakes (SettlementSurfaceBaker.js), .ptl.json recipes (SettlementProceduralBaker.js and SettlementSurfaceLibrary.js) and the terrain surface bake script.

**How.** Keep it as a dependency and fix three loose ends first.

1. Make three a peer upstream, or consume `@drusniel/ptl-runtime` (see Phase 0).
2. Bump to head (863c135) with a full hash.
3. scripts/lib/surface-bake-browser.mjs loads `/node_modules/procedural-texture-lab/dist-runtime/surface.js` by a hard path. Resolve it through the package instead, so a rename or a layout change does not break the bake.
4. scripts/export-ptl-settlement-recipes.mjs expects a sibling checkout at `../procedural-texture-lab`, but the repository is called drusniel-procedural-textures. Fix the default or read it from config.
5. Then use `./layers` for the surface coatings work (moss, lichen, dirt and wear, status item 77), instead of growing that in the world builder.

**Watch for.** GPU bake cost during town loading; time it with the existing town QA.

## NPCs

**What it gives.** People of six races and 63 trades, creatures, motion, expressions, crowds drawn as pictures from 45 m, and GLB export.

**Where it fits.** Already in: src/editor/people/made/npcLibrary.js loads it on demand; MadePeople.js and planTownBodies.js use it; `libraryPeople` in config/exploration.yaml turns it on in all towns.

**How.** This is the most advanced integration. What is left is finishing, not wiring.

1. Replace the world builder’s own `recipeOf()` in planTownBodies.js with the library’s `recipeOfResident`, so the mapping from simulator residents to recipes lives in one place. This matters for Phase 5, because the Population Simulator’s lab already uses that function.
2. Complete native visual and performance acceptance across towns (the status ledger lists it as open), including the `reduced` and `hybrid` material modes and the revision 3 art review.
3. Cover the cases that still use stand-ins: races with no body (gnome, giant, rakhnid, serpent), outlaws and other fightable actors, holds, caverns and animals.
4. Only after that, retire the older character pipeline (build-mock-people, prepare-character-assets, the resident LOD bake and src/editor/people stand-ins). Keep it while any fallback case remains.

## Houses

**What it gives.** Houses, towers, gates, props and walls from 509 presets; a builder with workers and an IndexedDB store, instanced copies, ground contact, interiors with sun shafts, collision and walk maps, and a wall API with its own save format.

**Where it fits.** It replaces the generator parts of src/editor/workshop (308 files, about 47.6k lines) and src/editor/construction (139 files, about 23.9k lines). The README’s P2 already names this as the goal.

**Key finding.** The library’s kernel is a fork of those two folders. In workshop, 209 files overlap: 122 identical, 87 changed. In construction, 77 overlap: 63 identical, 14 changed. The faster generator and the two wall fixes the status ledger mentions exist only in the library (steep wall tops climbing in whole blocks in CurvedCoursePacker, and the flat profile in WallTopEdit that stops far stones moving). The world builder has about 160 files the library lacks: the editor layers (interaction, history, locality, relationships, UI, gestures, radial menus), the construction render path, the store, the schema and persistence.

**How.** Keep the world builder’s editor layers. Replace the generators underneath them with the library.

1. **Bring the fixes back first.** Port the 14 construction and the generator and village differences from the library into the world builder, so both trees agree. Run test/, tests/ and the `qa:construction:*` and `qa:workshop:*` suites. This pays off on its own and makes later diffs meaningful.
2. **Add the dependency** pinned to a full hash, with the Vite worker entries for `./worker` and `./walls-worker`, and add it to the labs smoke test.
3. **Widen the library’s exports** in the house repo. Settlement code and locations/gen/dwarvenMasonry.js import internals the package does not expose today: ProceduralRandom, WorkshopProjectedUv, the workshop materials, HouseDressing, GeneratedHouseGrammar, CurvedCoursePacker, CubicBezierPath, OpeningLayout and others. Promote them to a documented subpath (for example `./kernel`) rather than reaching into package-dist.
4. **Settlements first.** Switch the settlement renderers to the library’s house builder and instanced copies, pointing `setHouseTextureBase` at the world builder’s own textures folder (check that stone-grain.webp is there). Compare look and timing with `qa:settlement:lab` and the town QA in the native queue.
5. **Walls through an adapter.** Keep ConstructionStore and its versioned schema, and write an adapter from a construction record to the library’s wall format, used behind ConstructionCompilerClient. Saved worlds then keep working with no migration.
6. **Remove the copies** one folder at a time. Move the tests that only cover generation into the house repo (its tests/kernel already mirrors many), and keep the editor tests here.
7. **Config.** The library compiles its YAML into the bundle at build time, so the world builder cannot tune it at run time. Decide which settings the world builder must own and pass them in as options; drop the duplicate YAML (opening rules and the wall kernel are already identical; craftsmanship differs).

**Watch for.** Hidden behaviour changes in the 87 changed workshop files; the world builder’s incremental and locality-aware rebuilds, which the library does differently; generator changes invalidating cached meshes; browser QA scripts that use world builder paths.

## Population Simulator

**What it gives.** The World Simulator as a TypeScript library with no server and no runtime dependencies, plus plots and conspiracies, rumours, moments to compare and a worker client. It reproduces the Python engine’s history from the same seed when plots are off.

**Where it fits.** Behind src/editor/sleep/WorldSimulatorClient.js, which today calls the Python service in world-simulator/ through the Vite proxy (scenario `world-below`, seed 1212, delved scope, up to 60 days per sleep, 20 s timeout).

**How.** Add a local back end behind the existing client, then retire the duplicated rules.

1. **Fill the API gaps in the library.** The game calls outlaws (with slain and evidence), meetings and an event feed. The library’s host has no `meet()`, `foundCamps()` takes no slain or evidence, and there is no feed shaped like the Python journal (day, kind, message, event id). Add those to the host and the worker protocol.
2. **Add the dependency** pinned by hash, with the worker entry in Vite.
3. **Local back end.** Write a local implementation of the client’s interface using the library’s worker client. Add a switch in config/sleep.yaml (`backend: http | local`) and keep HTTP as the fallback. Keep the game export format (schema v1) that WorldSimRoster already reads.
4. **Persistence.** The Python service keeps scenarios on disk. The local back end needs save and load into IndexedDB or the game save, keyed by scenario and map. Saves are not compatible across the two engines, so plan a one-time reset of the `world-below` scenario.
5. **Parity tests.** Run the library’s first-engine fixtures for the game’s own case (delved, seed 1212, plots off), diff the library’s game export against the Python one over the same days, and port test/sleep.test.js to the local back end.
6. **Retire the duplication.** Regenerate public/world-sim/\* and underground-towns.json from the library with a Node script, and take `dev:simulator` off the game’s path. Keep world-simulator/ only for what the library lacks: LLM narration and dialogue, the run loop and the CLIs, until those move or are dropped.
7. **One source of rules.** Make the world builder’s YAML the source the simulator reads (the simulator’s import script already pulls Ilondar from here), so a rule change is made once.
8. **Clean up** src/sim once the QA scripts that still use it are moved.

**Watch for.** History changes once plots are on; the cost of 60 days over every delved town in a browser worker has not been measured; memory on large scopes; the 20 s timeout.

## Valleys

**What it gives.** Trees of many species, plants, grasses and blade templates, whole planted valleys, colliders, a worker-pool builder with an IndexedDB cache, and a three.js layer with its own instancing, foliage material, billboards, sky, sun and seasons.

**Where it fits.** Next to src/editor/stylized: forest (97 files), meadow grass (70), flora prototypes (11), impostors (21), LOD (42) and trample, plus the EZ-Tree candidate pipeline and close foliage. Several of these have failed or open performance gates in the status ledger.

**How.** Use it as a generator, not a renderer.

1. Add it pinned by hash with Vite worker config. The Population Simulator’s lab already uses Valleys and Stones together with workers and is a working template.
2. Spike tree and plant generation in a world builder worker, producing the library’s plain mesh buffers and feeding them into the world builder’s own instancing, impostors and LOD, behind a config flag. The library’s docs/library.md has a section on using your own renderer and a checklist titled for the world builder.
3. Map biome rows (the flora biome files and ForestSpeciesRegistry) to the library’s species, plants and grasses.
4. Keep the world builder’s impostors and drop the library’s billboards for far trees.
5. Do not use ValleyWorld or its scene: it owns sky, sun and seasons and would fight the world builder’s weather and lighting.
6. Grass later, if at all: BladeField would need a floating-origin offset and per-chunk ground nodes.
7. Retire the EZ-Tree pipeline and the hand-made flora prototypes only after `qa:vegetation:*` and the native gates pass.

**Watch for.** This is the riskiest of the six: lighting, wind and seasons overlap; the IndexedDB cache needs a budget; every accepted vegetation row in the ledger would need re-acceptance.

## Order of PRs

| # | PR | Repo | Depends on | Risk |
| --- | --- | --- | --- | --- |
| 1 | Shared plumbing: full hashes, HTTPS lock, Vite worker rule, labs smoke test, notices, status rows | World builder | None | Low |
| 2 | Textures: three as a peer (or ptl-runtime package) | Textures | None | Low |
| 3 | Textures bump; fix the hard bake path and the recipe export default | World builder | 1, 2 | Low |
| 4 | Stones bump; fingerprint check; worker generation | World builder | 1 | Low |
| 5 | NPCs: use the library’s resident mapping | World builder | 1 | Low |
| 6 | Houses: bring the library’s fixes back into the world builder | World builder | None | Medium |
| 7 | Houses: kernel subpath export | Houses | None | Low |
| 8 | Houses: dependency, settlements on the library | World builder | 1, 6, 7 | Medium |
| 9 | Houses: wall adapter behind the compiler client | World builder | 8 | Medium |
| 10 | Houses: remove duplicate generator folders, move tests | Both | 9 | High |
| 11 | Simulator: meetings, outlaws and event feed in the host | Population Simulator | None | Medium |
| 12 | Simulator: local back end behind a switch; persistence; parity tests | World builder | 1, 11 | Medium |
| 13 | Simulator: regenerate exports from the library; take the Python service off the game path | World builder | 12 | Medium |
| 14 | Stones packs for settlement stones and HLOD | World builder | 4 | Medium |
| 15 | Textures layers for surface coatings | World builder | 3 | Medium |
| 16 | Valleys spike: generator in a worker, behind a flag | World builder | 1 | High |
| 17 | Valleys: biome mapping, then retire EZ-Tree after QA | World builder | 16 | High |
| 18 | NPC stand-ins and old character pipeline retired | World builder | 5, acceptance | Medium |

PRs 6–10 and 11–13 can run in parallel. Each world builder PR updates its row in docs/status.md, as the repo’s rules require, and native GPU runs follow the queue rules.

## Risks across the plan

- **Install-time builds** with TypeScript 7 and Vite 8 for six libraries make installs slow and can break on a toolchain change. Publishing packages removes this.
- **Two copies of three.js** if any lab moves its three version before Textures becomes a peer.
- **Determinism.** Stones, Houses and Valleys say generation can change between versions. Anything saved by shape or cached by mesh needs the library version in its key.
- **Save compatibility** for walls (adapter) and simulator scenarios (reset).
- **Acceptance cost.** Most of the visible changes need native GPU runs, which only start when your PC is free.
- **Drift.** Until each duplicate is removed, a fix must be made twice. Doing the House back-port first and the simulator rule source early limits this.

## Open questions

1. Do you want the labs published to npm (or as release tarballs), or kept as GitHub installs?
2. Is the MIT licence on the House Lab’s kernel, which came from the CC BY-NC-ND world builder, what you intended?
3. For the simulator, is a reset of the `world-below` scenario acceptable when switching engines?
4. Should the LLM narration and dialogue stay in Python, or move to the TypeScript library later?
5. For Valleys, is the goal to replace the EZ-Tree trees, the meadow grass, or both?
6. Should the two private predecessor repos be archived?

## Limits of this review

The clones were shallow, and GitHub’s API was not available for the unattached repositories, so I could not count how many commits each pin is behind; I compared versions from the lock file instead. Line and file counts come from the clones as of 30 Dec 2026. Nothing was built or run.
