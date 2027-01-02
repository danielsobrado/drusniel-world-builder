# Project agent guidance

## Branches

Work only in `main`: commit there and push `main`. Do not create feature branches or worktrees, and do not leave work on one
— several sessions share this checkout, and work parked on a side branch has ended up diverging from `main` and needing
hand-merged conflicts. Pull before starting, and commit in-progress work rather than leaving it uncommitted for the next
session.

## Tests

Prefer the fast subset unless the full suite is necessary: the suite is ~1,400 files, each booting the engine in its own
process, so a full run takes minutes. `npm run test:fast` runs everything except the profiled slow tail
(`scripts/slow-tests.json` — full-scale settlement, interior and biome generation). Recommended:

- `npm run test:fast` — the default while iterating, and for changes confined to one area (plus that area's own test files,
  run directly).
- `npm test` (full) — before pushing changes to shared/core code (streaming, residency, terrain generation, config loading,
  startup), anything touching the excluded slow areas, renames/refactors that move identifiers across the codebase, and
  whenever the fast subset or a targeted file fails in a way that suggests wider breakage.

- `test/` holds kebab-case feature and behaviour tests, in area folders; `tests/` holds module and class tests named after
  their subject. Match the neighbours, keep one suite per subject, and put shared helpers in `test/helpers/` (`waitFor` in
  `async.js`, never fixed sleeps).
- Behavioural tests derive their expectations from the loaded config or a small fixture, so that a new config entry cannot
  break them. Only contract tests assert what is shipped.

## Documents

Documents are filed by purpose, then by area, as the [documentation index](docs/README.md) describes: `guides` for how
something works now, `plans`, `reports` for dated work, `queue` for runs that wait, and `qa` for evidence only. Put nothing
else directly in `docs/`, except the status page.

The [project status](docs/status.md) page is the only place that tracks what is implemented, enabled, pending or to do. Read
it before starting work, and update its row in the same commit when you finish, start, switch or drop something. Remove a
plan or report that is finished or replaced once nothing relies on it.

A document's file name ends with the date it was last updated, as `name-YYYY-MM-DD.md`, so a reader can tell at a glance
whether it may be outdated. When you change a document, rename it to the current date (`git mv`) and update every link to
it, in code and configuration too. The index lists the few kinds that carry no date.

## Reference screenshots

`screenshots/` in this repository, and in every lab's, is the source of truth for how the product looks now: one folder for
each minor version (`screenshots/0.11/`), with scenes and places that together show all it can do. Beside each picture
stands a file of the same name, `.md`, that says how to take it again: commit, address, world, place, camera, hour, weather
and settings. Both are made by `npm run screenshots` from the rows of `config/screenshots.yaml`; never by hand.

Take a scene again when its look changes, in the same commit, and add a row for a new kind of place. The folder of an older
version stays as it was, for comparison; do not make folders for patch versions or for versions that had none. Blind critics
compare these pictures between versions, between the game and its labs, and with scenes of other games.

## Labs and rules

The stone, house, NPC, texture and valley labs and the Population Simulator are libraries of this game. What the game needs
from one is built there, exported for WebGPU and reuse, and brought in by moving its pin; `src/labs/` holds the only
imports. Never keep a second version of a shape, material or scene a lab makes. A small shader formula of a lab's scene that no
library exports may be copied here, with a comment that names its source.

Everything must fit any place in any world: looks are rows of data, shapes grow from rules and a seed, and things are seated
by asking the surface or the volume. Nothing is tuned to one place, camera or seed; check a change on other seeds and places
too. Code files are not too big unless really necessary and are always SOLID; refactor if needed.

## Azgaar terrain compatibility

Azgaar is the canonical terrain format. Keep its 13 standard biome IDs as the engine's terrain IDs `0–12`, in Azgaar order,
without collapsing them into generic terrain groups. Persist non-standard biome definitions with the world and allocate
their terrain IDs deterministically from `32–254`.

Backward compatibility with the former plains/forest/desert/swamp/snow tile-ID scheme is not required. Do not add legacy
remapping or migration code unless a future task explicitly asks for it.

## QA and performance

Before changing terrain generation, chunk streaming, rendering, or residency behavior, read and follow the
[player movement performance QA guide](docs/guides/qa/perf-qa-2027-01-01.md). Use its deterministic harness to compare
streaming-sensitive changes.

For flicker, z-fighting or popping in any scene run the [flicker check](docs/guides/qa/flicker-qa-2027-01-01.md)
(`npm run qa:flicker -- --only <scene>`); add a scene as a row, never as a script of its own.

Before starting any QA run, check for and kill stalled or leftover QA servers (`serve-world-visual-snapshot.mjs`, idle
`vite`/`npm run dev` servers on QA ports such as `5173`/`5174`/`5270–5279`) and orphaned Playwright browser processes
(`playwright_chromiumdev_profile-*`) without touching the user's own browser windows. Always stop every dev or snapshot
server you start when a QA run finishes, fails, times out, or is interrupted, and verify no QA servers or ports remain open
afterwards.

For visual look clearances of individual features/arms, capture only the 4 most important poses (e.g.
`core-deciduous-off-12`, `core-rainforest-off-12`, `edge-deciduous-grassland-off-12`, `core-taiga-snow-12`) instead of all
24. Reserve the full 24-pose matrix for major milestones (e.g. combined `all` / V10 release gates).

## Long runs wait in the queue

Timed runs, anything that opens test windows, and long headless captures do not run while the user is at the PC. Add them to
the [long-run queue](docs/queue/long-run-queue-2027-01-02.md) with the command, server, SHA, preconditions and what to check
afterwards, and carry on with the rest of the task. Run the queue only when the user says in chat that the PC is free (night
or away), only the items they cover, after checking its preconditions. Afterwards record each result there, rename the file
to the new date and update this link.

## Shared GPU environmental optimization

Follow the [phased environmental GPU plan](docs/plans/rendering/shared-gpu-environment-optimization-2027-01-01.md) and
[native acceptance TODO](docs/queue/shared-gpu-environment-acceptance-todo-2027-01-01.md) when working on vegetation,
weather, snow, sand, particles or shared GPU preparation. Use existing owners. Since 2026-12-19 the user wants every
candidate on in `main` ahead of its native acceptance; the runs decide whether one stays on. Keep off only what a
measurement found costly or wrong (listed at the top of `config/render-enhancements.yaml`). Run headed/long tests only with
explicit user approval under the existing queue rules. The
[ordered environmental acceptance queue](docs/queue/shared-gpu-environment-run-queue-2027-01-01.md) is the dedicated
supplement to the general long-run queue; use `npm run qa:environment:cpu` for the focused non-browser preflight. The
[tranche 12 P0 report](docs/reports/critical-path/critical-path-review-tranche-12-p0-2026-12-14.md) records the pending
native acceptance for particle orientation, settlement materials/animation, shared atmospheric motion and resource
lifecycle.

## Pending ocean GPU acceptance

The [ocean GPU acceptance TODO](docs/queue/ocean-gpu-acceptance-todo-2026-12-25.md) is the dedicated queue for outstanding
water/FFT hardware work. Before further ocean optimization or enabling experimental flags, read it and check which gates
have actually passed. When the user explicitly confirms the GPU/PC is available for these runs, execute the pending gates in
order, following the [long-run queue preconditions](docs/queue/long-run-queue-2027-01-02.md). Do not start headed tests or
long captures without that permission. Record the tested SHA, adapter, commands, results, evidence paths and remaining
blockers in the TODO; update its date and links after editing. CPU tests, theoretical operation counts and software WebGPU
are not native GPU acceptance. Candidates are on by default (user decision 2026-12-19); a failed gate turns its candidate
off until fixed. No GitHub Actions.

## Workshop geometry and building chemistry

Before adding or substantially changing workshop geometry, walls, roofs, openings, stairs/traversal, supports, procedural
building detail, workshop snapping, or workshop persistence, read and follow:

- [Workshop geometry framework](docs/guides/workshop/workshop-geometry-framework-2026-08-19.md)
- [Workshop implementation plan](docs/plans/workshop/workshop-geometry-framework-plan-2026-08-19.md)
- [Tiny Glade public-behavior review](docs/reference/tiny-glade-workshop-behavior-review-2026-08-19.md)

Canonical workshop authoring state is semantic. Generated geometry is derived. Automatic building chemistry belongs to the
deterministic resolved layer unless the user explicitly promotes it. Do not add new mesh-to-component inference, whole-asset
rebuilds for known local edits, per-piece scene objects for large procedural detail sets, or new archetype-specific core
branches when the semantic/registry framework can represent the feature.

## People, animals and bandits

Everybody is made by the NPC library: see [library people](docs/guides/gameplay/library-people-2027-01-02.md). Who they are
is `config/people.yaml`. A new race, trade or look is made in that library, then its pin is moved; never add a person's
model, mesh or stand-in here. Animals, dens and bandit camps are data too: `config/wildlife.yaml` and `lairs` in
`config/region-peoples.yaml` — see
[wildlife, dens and bandit camps](docs/guides/gameplay/wildlife-and-bandits-2027-01-01.md). Animals are drawn by `Crowd`,
one draw call to a look: add an animal as a row, never as a mesh or mixer of its own. Where the simulator names a town's
outlaws they keep its camp (`banditBand`), and the slain stay dead through `SlainPeople`.

## Combat

Who hurts whom, and how hard, is `config/combat.yaml` — see
[combat and difficulty](docs/guides/gameplay/combat-2026-12-30.md). All harm goes through `Combat`, which applies the
player's difficulty: never take life from the player or a creature elsewhere. What follows a killing depends on who saw it
and what the spell left (`evidence`, `trace`); the simulator decides it, never the game. A new spell needs a row there with
the times of its effect, and a new animal its `life` (and `bite`, if fierce) in `config/wildlife.yaml`.

## Mining

How rock breaks, looks and sounds is the Stone Lab's; what the game adds is `config/mining.yaml` and `src/editor/mining/` —
see [mining](docs/guides/gameplay/mining-2027-01-02.md). A view that places rocks gives each a lasting id, leaves out those
`MinedRocks` names, and lists them in `RockTargets`.

## Sleep and the World Simulator

The World Simulator moves on only while the player sleeps, in a scenario of the game's own — see
[sleep and the World Simulator](docs/guides/gameplay/sleep-and-simulation-2026-12-31.md). The game must work without it.
Never step or change any other scenario from the game, and go through `WorldSimulatorClient`. Before each night it tells
whom the player has slain (`SlainPeople`) and met (`ResidentMemory`). Its rules are the Population Simulator's, in that
library's repository: change them there, move the pin and run `npm run export:world-sim`. The rules of the Python one in
`world-simulator/` are frozen since 2026-12-30; it stays for narration, its workbench and old scenarios.

## Noise textures

A CC0 library of tileable noise textures for shaders and VFX lives in `assets/source-library/noise/` (see its README:
cracks, voronoi, streak, vein, perlin, turbulence and more, 512 px). Prefer sampling one of these over stacking procedural
noise evaluations in a fragment shader. They are source material: convert the ones you use into `public/assets/textures/`,
packing greyscale noises into RGB channels, and load them on demand, never at startup.

## Task-specific agent skills

See the [skill catalog](.agents/README.md). Read the narrowest matching canonical `.agents/skills/<name>/SKILL.md` before
work; Claude discovers adapters in `.claude/skills/`. Prefer project-specific skills for architecture and relevant upstream
adaptations for techniques. Current code, repository rules and QA guides override examples. Skills do not authorize extra
dependencies, features, GitHub Actions or long GPU runs. Maintain one canonical copy.

For interior visual quality or architectural planning, consult the
[interior programme](docs/plans/interior-hybrid-gi/README.md) and the canonical `drusniel-interior-art-direction`,
`drusniel-interior-materials` and `drusniel-interior-lighting` skills as relevant. For approved interactive props, books or
magical fixtures, consult the corresponding gameplay skills. These techniques are suggestions to evaluate, not a mandatory
implementation sequence or scope expansion. Keep Astra free to select better approaches and require real visual and
performance evidence.
