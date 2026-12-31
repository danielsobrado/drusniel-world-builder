# Project agent guidance

## Branches

Work only in `main`: commit there and push `main`. Do not create feature
branches or worktrees, and do not leave work on one — several sessions share
this checkout, and work parked on a side branch has ended up diverging from
`main` and needing hand-merged conflicts. Pull before starting, and commit
in-progress work rather than leaving it uncommitted for the next session.

## Tests

Two test directories, both run by `npm test` (`node --test` over
`test/**/*.test.js` and `tests/**/*.test.js`); `npm run test:coverage` adds
Node's built-in coverage report.

Prefer the fast subset unless the full suite is necessary: the suite is
~1,400 files, each booting the engine in its own process, so a full run
takes minutes. `npm run test:fast` runs everything except the profiled
slow tail (`scripts/slow-tests.json` — full-scale settlement, interior
and biome generation). Recommended:

- `npm run test:fast` — the default while iterating, and for changes
  confined to one area (plus that area's own test files, run directly).
- `npm test` (full) — before pushing changes to shared/core code
  (streaming, residency, terrain generation, config loading, startup),
  anything touching the excluded slow areas, renames/refactors that move
  identifiers across the codebase, and whenever the fast subset or a
  targeted file fails in a way that suggests wider breakage.

- `test/` — kebab-case feature/behaviour tests (`derived-cache-core.test.js`);
  nearly every file there follows this. Subdirectories group areas
  (`test/towns/`, `test/render/`, …).
- `tests/` — module/class tests, named after their subject: PascalCase for
  classes (`ConstructionMasonry.test.js`), camelCase for modules and features
  (`forestLeafTint.test.js`). `tests/sim/` holds simulator tests.
- Shared helpers live in `test/helpers/` (async settling/polling in
  `test/helpers/async.js` — prefer `waitFor` over fixed sleeps);
  `tests/helpers/` holds a few subject-specific fixtures. Put new shared
  helpers in `test/helpers/`.
- New tests: match the naming of neighbouring files for the same subject, and
  keep one suite per subject — do not split a subject across both directories.
- Behavioural tests should not hardcode shipped-config contents (biome/species
  ids, canopy tables) in assertions; derive expectations from the loaded
  config or use a small fixture, so adding a config entry cannot break them.
  Contract tests that deliberately assert shipped config matches its YAML are
  the exception.

## Documents

Documents are filed by purpose, then by area, as the [documentation index](docs/README.md) describes: `guides` for how
something works now, `plans`, `reports` for dated work, `queue` for runs that wait, and `qa` for evidence only.
Put nothing else directly in `docs/`, except the status page.

The [project status](docs/status.md) page is the only place that tracks what is implemented, enabled, pending or to do. Read it
before starting work, and update its row in the same commit when you finish, start, switch or drop something. Remove a plan or
report that is finished or replaced once nothing relies on it.

A document's file name ends with the date it was last updated, as
`name-YYYY-MM-DD.md`, so a reader can tell at a glance whether it may be
outdated. When you change a document, rename it to the current date
(`git mv`) and update every link to it, in code and configuration too.
The index lists the few kinds that carry no date.

## Azgaar terrain compatibility

Azgaar is the canonical terrain format. Keep its 13 standard biome IDs as the
engine's terrain IDs `0–12`, in Azgaar order, without collapsing them into
generic terrain groups. Persist non-standard biome definitions with the world
and allocate their terrain IDs deterministically from `32–254`.

Backward compatibility with the former plains/forest/desert/swamp/snow tile-ID
scheme is not required. Do not add legacy remapping or migration code unless a
future task explicitly asks for it.

## QA and performance

Before changing terrain generation, chunk streaming, rendering, or residency
behavior, read and follow the [player movement performance QA guide](docs/guides/qa/perf-qa-2026-12-22.md).
Use its deterministic harness to compare streaming-sensitive changes.

Before starting any QA run, check for and kill stalled or leftover QA servers
(`serve-world-visual-snapshot.mjs`, idle `vite`/`npm run dev` servers on QA
ports such as `5173`/`5174`/`5270–5279`) and orphaned Playwright browser
processes (`playwright_chromiumdev_profile-*`) without touching the user's own
browser windows. Always stop every dev or snapshot server you start when a QA
run finishes, fails, times out, or is interrupted, and verify no QA servers or
ports remain open afterwards.

For visual look clearances of individual features/arms, capture only the 4 most
important poses (e.g. `core-deciduous-off-12`, `core-rainforest-off-12`,
`edge-deciduous-grassland-off-12`, `core-taiga-snow-12`) instead of all 24.
Reserve the full 24-pose matrix for major milestones (e.g. combined `all` / V10
release gates).

## Shared GPU environmental optimization

Follow the [phased environmental GPU plan](docs/plans/rendering/shared-gpu-environment-optimization-2026-12-13.md)
and [native acceptance TODO](docs/queue/shared-gpu-environment-acceptance-todo-2026-12-25.md)
when working on vegetation, weather, snow, sand, particles or shared GPU preparation.
Use existing owners. Since 2026-12-19 the user wants every candidate on in `main`
ahead of its native acceptance; the runs decide whether one stays on. Keep off only what a
measurement found costly or wrong (listed at the top of `config/render-enhancements.yaml`).
Run headed/long tests only with explicit user approval under the existing queue rules.
The [ordered environmental acceptance queue](docs/queue/shared-gpu-environment-run-queue-2026-12-18.md)
is the dedicated supplement to the general long-run queue; use
`npm run qa:environment:cpu` for the focused non-browser preflight.
The [tranche 12 P0 report](docs/reports/critical-path/critical-path-review-tranche-12-p0-2026-12-14.md)
records the pending native acceptance for particle orientation, settlement
materials/animation, shared atmospheric motion and resource lifecycle.

## Pending ocean GPU acceptance

The [ocean GPU acceptance TODO](docs/queue/ocean-gpu-acceptance-todo-2026-12-25.md)
is the dedicated queue for outstanding water/FFT hardware work. Before further
ocean optimization or enabling experimental flags, read it and check which
gates have actually passed. When the user explicitly confirms the GPU/PC is
available for these runs, execute the pending gates in order, following the
[long-run queue preconditions](docs/queue/long-run-queue-2026-12-31.md). Do not start
headed tests or long captures without that permission. Record the tested SHA,
adapter, commands, results, evidence paths and remaining blockers in the TODO;
update its date and links after editing. CPU tests, theoretical operation counts
and software WebGPU are not native GPU acceptance. Candidates are on by default
(user decision 2026-12-19); a failed gate turns its candidate off until fixed. No GitHub Actions.

## Workshop geometry and building chemistry

Before adding or substantially changing workshop geometry, walls, roofs,
openings, stairs/traversal, supports, procedural building detail, workshop
snapping, or workshop persistence, read and follow:

- [Workshop geometry framework](docs/guides/workshop/workshop-geometry-framework-2026-08-19.md)
- [Workshop implementation plan](docs/plans/workshop/workshop-geometry-framework-plan-2026-08-19.md)
- [Tiny Glade public-behavior review](docs/reference/tiny-glade-workshop-behavior-review-2026-08-19.md)

Canonical workshop authoring state is semantic. Generated geometry is derived.
Automatic building chemistry belongs to the deterministic resolved layer unless
the user explicitly promotes it. Do not add new mesh-to-component inference,
whole-asset rebuilds for known local edits, per-piece scene objects for large
procedural detail sets, or new archetype-specific core branches when the
semantic/registry framework can represent the feature.

Code files are not too big unless really necessary and are always SOLID; refactor if needed.

## People, animals and bandits

People without a model are stand-ins built from `config/mock-people.yaml` — see [stand-in people](docs/guides/gameplay/mock-people-2026-12-31.md).
Towns named in `libraryPeople` (`config/exploration.yaml`), bandits (`fighters`) and the people of holds and cities below (`places`) try the NPC library in their place — see [library people](docs/guides/gameplay/library-people-2026-12-31.md).
Animals, dens and bandit camps are data too: `config/wildlife.yaml` and `lairs` in `config/region-peoples.yaml` — see
[wildlife, dens and bandit camps](docs/guides/gameplay/wildlife-and-bandits-2026-12-31.md). Both are drawn by `Crowd`, one draw call to a look: add a race,
trade or animal as a row, never as a mesh or mixer of its own. Where the simulator names a town's
outlaws they keep its camp (`banditBand`), and the slain stay dead through `SlainPeople`.

## Combat

Who hurts whom, and how hard, is `config/combat.yaml` — see [combat and difficulty](docs/guides/gameplay/combat-2026-12-30.md). All harm goes through
`Combat`, which applies the player's difficulty: never take life from the player or a creature elsewhere.
What follows a killing depends on who saw it and what the spell left (`evidence`, `trace`); the simulator decides it, never the game. A new spell needs a
row there with the times of its effect, and a new animal its `life` (and `bite`, if fierce) in `config/wildlife.yaml`.

## Sleep and the World Simulator

The World Simulator moves on only while the player sleeps, in a scenario of the game's own — see
[sleep and the World Simulator](docs/guides/gameplay/sleep-and-simulation-2026-12-31.md). The game must work without it. Never step or change any other
scenario from the game, and go through `WorldSimulatorClient`. Before each night it tells whom the player has slain (`SlainPeople`) and met
(`ResidentMemory`).
Its rules are the Population Simulator's, in that library's repository: change them there, move the pin and run `npm run export:world-sim`.
The rules of the Python one in `world-simulator/` are frozen since 2026-12-30; it stays for narration, its workbench and old scenarios.

## Noise textures

A CC0 library of tileable noise textures for shaders and VFX lives in
`assets/source-library/noise/` (see its README: cracks, voronoi, streak, vein,
perlin, turbulence and more, 512 px). Prefer sampling one of these over stacking
procedural noise evaluations in a fragment shader. They are source material:
convert the ones you use into `public/assets/textures/`, packing greyscale
noises into RGB channels, and load them on demand, never at startup.

## Task-specific agent skills

See the [skill catalog](.agents/README.md). Read the narrowest matching canonical `.agents/skills/<name>/SKILL.md` before work; Claude discovers adapters in `.claude/skills/`. Prefer project-specific skills for architecture and relevant upstream adaptations for techniques. Current code, repository rules and QA guides override examples. Skills do not authorize extra dependencies, features, GitHub Actions or long GPU runs. Maintain one canonical copy.

For interior visual quality or architectural planning, consult the [interior programme](docs/plans/interior-hybrid-gi/README.md) and the canonical `drusniel-interior-art-direction`, `drusniel-interior-materials` and `drusniel-interior-lighting` skills as relevant. For approved interactive props, books or magical fixtures, consult the corresponding gameplay skills. These techniques are suggestions to evaluate, not a mandatory implementation sequence or scope expansion. Keep Astra free to select better approaches and require real visual and performance evidence.
