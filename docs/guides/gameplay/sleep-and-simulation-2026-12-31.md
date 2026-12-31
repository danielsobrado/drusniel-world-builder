# Sleep and the World Simulator

Built 17 December 2026, at the owner's request: the World Simulator runs while the character sleeps.

## Sleeping

Press **T** while walking, or **SLEEP** on a touch screen. One sleeps until 07:00, or eight hours by day, and wakes with
life, mana and stamina full. One cannot sleep in water, in the air, or with a fierce beast or a bandit within 35 m.

## What the simulator does meanwhile

1. The screen goes dark and the game's clock goes on.
2. The simulator hears whom the player has slain since, and who saw it ([bandits with a name](wildlife-and-bandits-2026-12-31.md#bandits-with-a-name))
   and whom they have met for the first time ([world-sim residents](world-sim-residents-2026-12-18.md)).
3. It lives through the whole days that have passed since one last slept: one at least, 60 at most.
4. The game takes over its people as they are now. Who died or moved away is gone, who changed trade stands elsewhere.
5. One wakes to the simulator's date and up to two pieces of its news.

The simulator runs in the page, on a thread that lives for one night: `@drusniel/population-simulator`, whose
[plan](../../plans/libraries/lab-integration-population-simulator-2026-12-30.md) says what was measured. Nothing has to be
started beside the game, and a built game has it too. The thread reads the map (`maps/`, the one named in `config/sleep.yaml`)
and its last save, lives through the days ten at a time, hands over the people, and writes the new save once one is awake
again. If time runs out (20 s), one wakes to the days that did pass. Every question to the thread
and to the disk has that limit, so neither can keep a sleeper in the dark.

**What is kept** is in the browser's database `drusniel-world-sim`: the scenario, the one before it, and its people. It is a save,
not a cache, and clearing the derived data cache leaves it alone. A save that cannot be read gives way to the one before it,
and then to a new beginning; either is told again of everybody the player has slain or met. These count as told only once the night is kept.

**The game has a scenario of its own**, "World below", made from the map the first time one sleeps. It covers every town with
a city or a hold below (the scope `delved`). There is one for all worlds in a browser, and loading an older game does not turn
it back. To begin again, delete that database while the game is closed.

When the game is loaded again, towns show the people of the last night, and before the first one the export in
`public/world-sim/` (`npm run export:world-sim`). The game has no plots yet: the library knows them, and `changes` in
`config/sleep.yaml` keeps them out.

### The simulator as a service

The Python simulator's rules are frozen since 30 December 2026: a rule changes in the library only, so the two tell different histories.

`backend: http` in `config/sleep.yaml` asks the Python simulator instead: `npm run dev:simulator` beside `npm run dev`, where its
workbench can open the scenario too. It has a history of its own, which does not come over. Without it one sleeps just the same,
the people stay as they were, and the banner says so. A built game without Vite before it has no way there.
To begin again, delete `world-simulator/data/scenarios/world-below` while it is stopped.

## Where it is decided

| What | Where |
| --- | --- |
| Hours, key, distances, the scenario, limits | [`config/sleep.yaml`](../../../config/sleep.yaml) |
| A night, step by step | [`Sleep`](../../../src/editor/sleep/Sleep.js) |
| Whom to tell, how many days, what news | [`WorldSimulatorClient`](../../../src/editor/sleep/WorldSimulatorClient.js) |
| The simulator in the page, and what it keeps | [`LocalSimulatorBackend`](../../../src/editor/sleep/LocalSimulatorBackend.js), [`SimulatorSaves`](../../../src/editor/sleep/SimulatorSaves.js), [`simulatorScenario`](../../../src/labs/simulatorScenario.js) on its thread |
| The simulator as a service | [`HttpSimulatorBackend`](../../../src/editor/sleep/HttpSimulatorBackend.js) |
| Whose people towns show | [`WorldSimRoster`](../../../src/editor/actors/WorldSimRoster.js) |
| The way to the service, `/world-sim-api/scenarios` | [`vite.config.js`](../../../vite.config.js); nothing else of the simulator is reachable through it |

`qa:perf` runs never ask the simulator.

## Checked

`test/sleep.test.js` against the service, `test/sleep-local-simulator.test.js` against the library itself. On 30 December 2026 in a
headless Chromium: ten nights of 60 days with a reload after the fifth went on from day 300 to 600, and the page was never held
up for more than 40 ms. A night of 60 days took 7 to 10 s on that busy machine without a graphics card; most nights are one day.
Native times: item 94 of the [queue](../../queue/long-run-queue-2026-12-31.md).

## Not yet

- The scenario covers Umbra'kor's towns and the dwarven ones of Stonehold. Those of the other realms have nobody by name. See [world-sim residents](world-sim-residents-2026-12-18.md).
- One sleeps on the spot; beds and bedrolls have no meaning yet.
