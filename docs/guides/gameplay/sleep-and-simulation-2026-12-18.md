# Sleep and the World Simulator

Built 17 December 2026, at the owner's request: the World Simulator runs while the character sleeps.

## Sleeping

Press **T** while walking, or **SLEEP** on a touch screen. One sleeps until 07:00, or eight hours by day, and wakes with
life, mana and stamina full. One cannot sleep in water, in the air, or with a fierce beast or a bandit within 35 m.

## What the simulator does meanwhile

1. The screen goes dark and the game's clock goes on.
2. The simulator hears whom the player has slain since, and who saw it ([bandits with a name](wildlife-and-bandits-2026-12-18.md#bandits-with-a-name))
   and whom they have met for the first time ([world-sim residents](world-sim-residents-2026-12-18.md)).
3. It lives through the whole days that have passed since one last slept: one at least, 60 at most.
4. The game takes over its people as they are now. Who died or moved away is gone, who changed trade stands elsewhere.
5. One wakes to the simulator's date and up to two pieces of its news.

A night takes the simulator about five seconds for its 79 towns, so the screen stays dark a little longer than the 2.4 s
it is dark at least. The very first night makes the scenario as well and takes about nine.

**It has to be running:** `npm run dev:simulator` beside `npm run dev`. Without it one sleeps just the same, the people stay
as they were, and the banner says so. A built game without Vite before it has no way to the simulator.

**The game has a scenario of its own**, "World below", made from the imported world the first time one sleeps. It can be
opened in the simulator's workbench like any other. It covers every town with a city or a
hold below (the scope `delved`). The pilot baseline is never moved. To begin again, delete
`world-simulator/data/scenarios/world-below` while the simulator is stopped. A scenario keeps the towns it was made with, so
the earlier `game-world`, with three towns, is no longer used and can be deleted.

When the game is loaded again, towns show the people of that scenario if the simulator runs, and otherwise the export in
`public/world-sim/`.

## Where it is decided

| What | Where |
| --- | --- |
| Hours, key, distances, the scenario, limits | [`config/sleep.yaml`](../../../config/sleep.yaml) |
| A night, step by step | [`Sleep`](../../../src/editor/sleep/Sleep.js) |
| Talking to the simulator | [`WorldSimulatorClient`](../../../src/editor/sleep/WorldSimulatorClient.js) |
| Whose people towns show | [`WorldSimRoster`](../../../src/editor/actors/WorldSimRoster.js) |
| The way there, `/world-sim-api/scenarios` | [`vite.config.js`](../../../vite.config.js); nothing else of the simulator is reachable through it |

`qa:perf` runs never ask the simulator.

## Checked

`test/sleep.test.js`, and once against the real simulator through Vite in a browser: the scenario was made, three nights moved
it from 1 January to 22 March 1212, and the town's people followed.

## Not yet

- The scenario covers Umbra'kor's towns and the dwarven ones of Stonehold. Those of the other realms have nobody by name. See [world-sim residents](world-sim-residents-2026-12-18.md).
- One sleeps on the spot; beds and bedrolls have no meaning yet.
