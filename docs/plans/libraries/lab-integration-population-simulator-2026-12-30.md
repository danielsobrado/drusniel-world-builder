# Lab integration: Population Simulator

Part of the [lab integration plan](lab-integration-plan-2026-12-30.md). PRs 14, 15, 16 and 25. Version 0.1.0-beta.0, pinned here at its
head `bee5130`. All four are done (30 December); item 94 of the [queue](../../queue/long-run-queue-2026-12-30.md) checks a night on the desktop.

## What happens today

While the player sleeps, `src/editor/sleep/Sleep.js` asks `WorldSimulatorClient.js` to let up to 60 days pass. The client talks to the Python service in `world-simulator/` through Vite's proxy: scenario `world-below`, seed 1212, all towns with a city or hold below,
20 s at most. Without the service everybody stays as they were. **A built game without Vite's proxy cannot reach it at all,** so for players the feature does not exist until the engine runs in the browser.

## What the check showed

Run here with the game's own scenario: 79 towns, 631,345 people, 1,699 of them named.

| Step | Time or size |
|---|---|
| Load the map (3.46 MB) and make the scenario | 0.14 s and 1.3 to 1.5 s |
| Camps of outlaws | About 0.5 s |
| 1 day; 30 days; 60 days | 0.43 s; 0.8 to 0.9 s; 1.7 to 2.0 s |
| 60 days after four years of play | Up to 3.2 s |
| Export for the game | 1.0 to 1.3 s, 1.8 MB, 79 files |
| Save | 35.7 MB of JSON, 45 MB after four years; 1.84 MB with gzip in about 50 ms |
| Load a save | 0.62 s |

The [sleep guide](../../guides/gameplay/sleep-and-simulation-2026-12-30.md) gives about 5 s a night for Python and 9 s for the first. The screen is dark for at least 2.4 s anyway, so a night in the browser fits.

- **Parity holds:** the library's three fixtures of the first engine give the same digests.
- **The export fits the game:** same 79 files and the same people as `public/world-sim/`. Underground towns are equal in all 79. It differs in the map's fingerprint, the length of checksums, camps, and some introductions; the game checks only schema and version.
- **One step or many is the same:** 60 days at once, six times 10, and 1 plus 59 end with the same checksum.
- **The map id matters:** without `mapId: 'ilondar-2026'` regions do not resolve, and only 62 towns appear.

### The fault

**The game's scenario stops for good on day 780.** Every later step throws `ConsistencyError: … began after someone in it had died`. Seed 7 stops on day 660, seed 99 on day 90, with plots on or off. Since a step is
deterministic, loading and trying again never helps.

**Cause.** `householdTies` in `simulator:src/library/people/kinship.ts` marries the two eldest adults of a household and dates it to when the younger was 18. Adults here include working people under 18, so the date can lie years in the future. If one of them dies first, the
check in `simulator:src/library/people/checks.ts` refuses the state.

**The Python engine has the same lines** in `world-simulator/backend/src/world_sim/simulation/people/kinship.py` and the same check. Whether it stops on the same day is **unverified**: its packages were not installed here.

## PR 25: the marriage fault (both engines)

**Done.** Ten seeds ran for 3,600 days without a fault, and both engines give the same state in the three parity cases. Python had the fault too. Its existing
scenarios lose their future marriages on loading.

**Goal.** A scenario can go on for years.

```ts
// Before: simulator:src/library/people/kinship.ts
if (COUPLES.includes(kind) && fits) {
// After: nobody is married before the younger is of age on day 0
const ofAge = Math.max(...couple.map((p) => p.birthDay)) + config.marryFromAge * year <= 0;
if (COUPLES.includes(kind) && fits && ofAge) {
```

**Tried here on a copy:** seeds 1212, 7 and 99 ran for 1,500 to 1,620 days without a fault.

**What it changes.** Households start with fewer couples, so all three parity digests change. Fix Python in the same way, record the fixtures again from it, and check that both agree. Existing scenarios keep their future marriages:
on loading, drop a generated tie that starts after today.

**Files.** The two `kinship` files, `simulator:tests/fixtures/first-engine.json`, a new test that runs 720 days for three seeds in each engine.

**Accept when** ten seeds run for 3,600 days without a fault and both engines agree. **Size** S. **Risk** medium: every history changes. **Depends on** nothing. **Worth doing even if nothing else here is:** the game runs the Python engine now.

## PR 14: what the game asks for (Population Simulator)

**Done.** The id was in the save already, so its version stays.

**Goal.** The worker's host offers what `Simulation` can already do. The first plan thought meetings, outlaws and a feed were missing; only the way to them is.

```ts
// simulator:src/library/worker/host.ts
// Before
create(options: { scope?; seed?; name?; changes? }): Overview;
foundCamps(): …;                                                       // calls simulation.outlaws() without arguments
// After
create(options: { id?: string; scope?; seed?; name?; changes? }): Overview;
outlaws(told?: { slain?: readonly string[]; evidence?: readonly unknown[] }): …;   // foundCamps stays as another name
meet(people: readonly string[]): …;
```

**No feed.** `step(days)` returns `frames[].events`, each with `day`, `kind` and `summary`, and `events({ fromDay })` exists.

**Cancel.** A step cannot be stopped while it runs, and needs no option for it: the caller asks for 10 days at a time. The longest such slice took 0.9 s here.

**Tests.** `simulator:tests/host.test.ts`: slain people stay dead, a meeting is remembered, an id is kept through save and load. **Saves:** if the id joins the save, raise `STATE_SCHEMA_VERSION`; nobody has saves yet.
**Size** S. **Risk** low. **Depends on** 25.

## PR 15: a local back end (world builder)

**Done,** with these differences: the back end has `tell` and `keep` beside `prepare` and `live`, so that whom one has slain counts as told only once the night is kept;
its thread has a worker of our own, because the save must be read and written there; and the people are kept beside the save, so that a reload shows them without starting the simulator.

**Goal.** Sleeping works without Python, in development and in a built game.

**Files.**

| File | Change |
|---|---|
| `src/editor/sleep/WorldSimulatorClient.js` | Keeps its three jobs: whom to tell, how many days, what news. Talks to a back end |
| `src/editor/sleep/HttpSimulatorBackend.js` *(new)* | What `#ask` does today |
| `src/editor/sleep/LocalSimulatorBackend.js` *(new)* | The worker client, from `src/labs/simulator.js` *(new)* |
| `src/editor/sleep/SimulatorSaves.js` *(new)* | The database |
| `config/sleep.yaml` | `backend: http` or `local`, `sliceDays: 10` |
| `package.json`, `scripts/lib/lab-entries.mjs` *(new in PR 1)*, `THIRD_PARTY_NOTICES.md` | The dependency |

```js
/** @typedef {object} SimulatorBackend
 * @property {(signal: AbortSignal) => Promise<?{ index: object, files: object }>} people    null where there is no scenario yet
 * @property {(told: { slain: string[], evidence: object[], met: string[] }, signal: AbortSignal) => Promise<'told' | 'created'>} prepare
 * @property {(days: number, signal: AbortSignal) => Promise<{ date: object, events: { day: number, kind: string, message: string }[] }>} step
 * @property {() => void} dispose */
```

`created` tells the client to tell everything again, as it does now with `tell(known.all, false)`. The game gives `step` events of any kind; the client goes on leaving out `promoted`.

**Data flow.**

| Step | Where |
|---|---|
| First sleep: load the library, the map and the rules | Worker. The map file has to be served with the game: 3.46 MB, less when compressed; load it only then |
| Read the save, unzip, parse, `load` | Worker |
| Outlaws, meetings, slices of 10 days | Worker; between slices it looks for a cancel |
| Export, then post it to the page | Worker to main: 1.8 MB, copied, about once a night |
| Turn the state into text, zip, store | Worker, after the player is awake |

The save never crosses to the main thread. A copy of the state took 0.25 s here.

**Save format.**

```ts
// IndexedDB 'drusniel-world-sim', version 1, store 'saves', key = scenario id, and id + ':previous'
interface StoredScenario {
  readonly schema: 1;
  readonly engine: '@drusniel/population-simulator';
  readonly engineVersion: string;          // to explain a refusal, never to refuse by itself
  readonly stateSchema: number;            // the library's own
  readonly mapFingerprint: string;
  readonly day: number;
  readonly savedAt: number;
  readonly bytes: Uint8Array;              // gzip of the library's save
}
```

Write the new save and move the old one to `:previous` in one transaction. If a save does not load, try the previous one, then make a new scenario and say so. This is not a cache: it must not go into the derived data cache, and clearing that cache must not touch it.

**Migration.** None from Python ([decision 2](lab-integration-plan-2026-12-30.md#2-resetting-world-below)). The first local night makes a new scenario and hands over everybody slain and met, from `drusniel.worldSim.slain.v1` in local storage and the resident memory.

**Hidden coupling.**

- **One scenario for all worlds.** Its key is the scenario's id, not the player's world. A second world would share its history, as with Python today. Add the world's id to the key when more than one world has people.
- **Loading an older game** does not turn the simulator back: people may know what has not happened yet. That is so today as well; note it, do not solve it here.
- **`timeoutMs`** is 20 s and written for HTTP. Locally, count from the first slice, and wake the player with the days that did pass.
- **Rules:** the library bundles its own copy of the cultures and peoples. `simulator:scripts/import-ilondar.mjs` takes them from here, so run it whenever `config/cultures.yaml` or `config/region-peoples.yaml` changes. A test compares the hashes.

**Memory.** About 106 MB of heap in Node with the scenario loaded. End the worker when the night is saved, so that none of it stays while playing. Loading again costs about a second, in the dark.

**Fallback.** `backend: local` that fails leaves people as they were, like a missing service. No silent change to HTTP: the two have different histories. **Rollback:** `backend: http`.

**Tests.** `test/sleep.test.js` runs against both back ends with a fake worker, `test/world-sim-residents.test.js`. New: save, reload, step equals step without reload; a cut-off write leaves the previous save readable; a night of 60 days in Node under 10 s.
In a browser `npm run qa:exploration`.

**Accept when** a night of 60 days in the built game ends within 5 s of the screen going dark on the laptop, no frame over 50 ms comes from it after waking, ten nights in a row work, and a reload in between changes nothing. The Node times above are the only baseline; browser times are
to measure.

**Size** M. **Risk** medium. **Depends on** 2, 14.

## PR 16: local by default (world builder)

**Done.** Of 1,699 residents and 412 outlaws all stay; five introductions and eighteen tiers differ. Which engine leads is still to decide.

**Goal.** Python is no longer on the game's path.

| File | Change |
|---|---|
| `config/sleep.yaml` | `backend: local` |
| `scripts/export-world-sim.mjs` *(new)* | Writes `public/world-sim/` with the library, in Node. With `--check` it fails when the files are out of date |
| `vite.config.js` | The simulator proxy only when `backend: http` |
| `docs/guides/gameplay/sleep-and-simulation-2026-12-30.md`, `docs/guides/gameplay/world-sim-residents-2026-12-18.md` | How it works now |

**The export changes who has an introduction** and the look of checksums. The 1,699 ids stay. Compare before and after and look at a few residents by hand.

**Keep `world-simulator/`** for narration, its run loop and its command line. After this PR it is an authoring tool. **Decide there and then which engine leads:** with two, each rule change is made twice. Recommendation: the library leads, Python is frozen.

**`src/sim`** is not dead yet: thirteen test files in `tests/sim/` and four scripts use it, more than [status.md](../../status.md) says. Removing it is separate work.

**Tests.** `test/world-sim-residents.test.js`, `test/sleep.test.js`, the export's `--check`. **Accept when** a fresh checkout without Python can sleep, in development and in a build, for two weeks of use.
**Size** M. **Risk** medium. **Depends on** 15. **Rollback:** `backend: http` and the old export from Git.

## Later, not planned here

- **Plots and rumours in the game.** The library has them; PR 15 keeps them on or off by one setting. Turning them on changes history, so do it before players have long saves.
- **Smaller saves.** 24 of 36 MB are the towns, much of it relationships between people. Compression solves the size on disk; reading and writing 45 MB of text still takes time in the worker.
