# Documentation

**[Project status](status.md)** says what is built, switched on, waiting for a run and still to do. It is the only place that
tracks this.

| Folder | What it holds |
|---|---|
| [guides](guides) | How something works now and the rules for changing it. Start here |
| [plans](plans) | What is meant to be built, and how |
| [reports](reports) | What was built, fixed, measured or reviewed on a given day |
| [queue](queue) | Runs that wait for the PC or the GPU |
| [qa](qa/README.md) | Evidence from QA runs: captures, logs and their notes |
| [reference](reference) | Lore, populations and studies of other games |
| [asset-bible](asset-bible/README.md) | Art direction for each realm, with briefs and prompts |
| [images](images), [screenshots](screenshots) | Pictures that documents use. How the game looks now is in [screenshots](../screenshots) of the repository |
| [licenses](licenses) | Notes on third-party licences |

## Guides

| Area | Covers |
|---|---|
| [world](guides/world) | Biomes, looks, skies, mountains and who lives where |
| [vegetation](guides/vegetation) | Foliage lighting, how ground plants are drawn |
| [water](guides/water) | Water domains and the offshore ocean |
| [rendering](guides/rendering) | Lighting, materials, snow and moss coats, post-processing, pipeline precache |
| [settlements](guides/settlements) | Towns, grown buildings, skylit holds, placement and openings |
| [workshop](guides/workshop) | Workshop geometry and city kits |
| [gameplay](guides/gameplay) | Player entry, combat, mining, spells, collision, people, wildlife, sleep |
| [assets](guides/assets) | Asset registry, startup, props, objects and sounds |
| [qa](guides/qa) | Performance QA, settle time, visual lab and acceptance runs |

## Plans

Single plans are filed by area. A plan in several parts has a folder of its own:

| Programme | Start with |
|---|---|
| Interior lighting | [README](plans/interior-hybrid-gi/README.md) |
| Biome visual quality | [Outdoor scenes, implementation order and local checks](plans/rendering/biome-visual-quality-2027-01-02.md) |
| Visual realism | [00 Start](plans/visual-realism/00-start-2026-12-20.md) |
| LOD transitions | [00 Baseline](plans/lod-transitions/00-baseline-2026-12-22.md) |
| Pass-specific rendering | [README](plans/pass-specific-rendering/README.md) |
| Performance | [Plan](plans/performance/performance-plan-2026-12-25.md) |
| Memory | [Optimization plan](plans/memory-optimization/memory-optimization-plan-2026-12-01.md) |
| Medieval construction | [README](plans/procedural-medieval-construction/README.md) |
| Wall builder | [README](plans/tiny-glade-wall-builder/README.md) |
| Ponlai rendering, PR A to I | [PR A](plans/ponlai/ponlai-pr-a-render-foundation-2026-11-20.md) |
| Rust and Bevy migration | [Roadmap](plans/rust-bevy/rust-bevy-incremental-migration-2026-11-22.md) |
| Lab libraries (stones, houses, textures, valleys, NPCs, population simulator) | [What is still to bring](plans/libraries/lab-integration-todo-2027-01-02.md) and [what each lab scene gives a biome](plans/libraries/lab-scenes-to-biomes-2027-01-02.md), then the [integration plan](plans/libraries/lab-integration-plan-2027-01-01.md), with one file for the shared parts, one for each lab, and one for [house styles and faster towns](plans/libraries/lab-integration-house-styles-and-towns-2026-12-31.md), plus [visual cohesion](plans/libraries/lab-integration-visual-cohesion-2026-12-31.md) and the [blind comparison prompts](plans/libraries/lab-integration-visual-gauntlet-2026-12-30.md) |

The World Simulator keeps its own documents in [world-simulator/docs](../world-simulator/docs).

## Filing a document

1. **Choose the folder by purpose, then by area.** Only this page and the status page go directly in `docs/`. If a plan becomes how
   the thing works, write or update its guide and leave the plan as the record.
2. **End the name with the date of its last update:** `name-YYYY-MM-DD.md`, in lower case with hyphens. When you change a
   document, rename it with `git mv` and update every link to it, in code and configuration too. A change to links alone
   is not an update.
3. **These carry no date:** `README.md`, `status.md`, the asset bible and licence notes, whose paths tools and other files rely on,
   and notes inside a QA folder that is already dated.
4. **Keep evidence in `qa/<subject>-YYYY-MM-DD/`** and the written conclusion in `reports/`. Git ignores new files in
   `qa/`, so add the ones worth keeping with `git add -f`.
5. **Record status in [status.md](status.md) only,** in the same commit as the work.
6. **Remove a plan or report once it is finished or replaced** and no guide, configuration or code still relies on it. First
   move what is still true into the guide. Git history keeps the original.
