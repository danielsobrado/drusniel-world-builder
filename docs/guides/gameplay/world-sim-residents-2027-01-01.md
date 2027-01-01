# World Simulator residents

Where the World Simulator's export covers a town, the residents walking its streets are the
simulator's named people, not cosmetic stand-ins. They stand where their life is and walk
between the town's gathering places. When the player stands beside one, the walking HUD
shows who they are. The export itself is described in the simulator's
[doc 09](../../../world-simulator/docs/09-game-export-2026-12-18.md).

## How it works

| Piece | Role |
|---|---|
| `WorldSimRoster` | Loads `public/world-sim/index.json` the first time a town is in range, then the town's file on approach. Nothing loads at startup. It keeps only towns still in range, and ignores an export with another schema or version. |
| `NamedResidents` | Turns a town's document into resident records, with the same count rule as cosmetic residents. Each walker keeps the simulator's person id. |
| `SettlementGathering` | Spots now name their `kind`: stall, square, bench, the building kind at a door, or street. |
| `NpcSystem` | A record with a `route` walks to its next route point every third walk, and wanders around wherever it is in between. Paths are checked every 3 m, so a long leg cannot cross a house. |
| `ResidentNameplate` | Shows the nearest named resident within `nameplateMeters` (see below) in the walking HUD. |
| `ResidentMemory` | Remembers, in the browser, who the player has met and how often, and whom the simulator has yet to hear of. |

**Where people stand:**
- caravan masters and traders: at the market stalls;
- innkeepers, smiths, bakers and clerics: at their door;
- other craftspeople: at a shop door;
- farmhands and miners: out along the main street;
- the retired: on a bench;
- people out of work: in the square.

When every fitting spot is taken, people share the least used one. Children are left out
until there is a child model. The first guard of a capital is the realm's champion, in
Lumeshire a paladin.

**How they look.** They are [made by the NPC library](library-people-2027-01-01.md) in their own race, which the simulator knows
(`identity.ancestryId`), in the clothes of their trade or country. An export without races leaves them to the shares of
their region.

**Below ground.** The people of an underground town are in its city too: [`namedPlace`](../../../src/editor/locations/residents/namedPlace.js)
gives each of them the post or the rounds of somebody nameless, so the number of people and their ways stay as the city
planned them. Watchmen stand at the gate, traders at the stalls, and the rest walk about. They keep their place when the
simulator has run on, and the nameplate works there as it does in the streets. A hold of Stonehold takes its people the
same way, and its soldiers stand watch too.

**The nameplate** shows the person's name, their trade and workplace, and one line: their
own introduction at a first meeting, and afterwards what is on their mind. It also shows how
many times the player has met them.

**They remember too.** Standing close enough to see somebody's name is a meeting. The simulator hears of each first one
before the next night, so from the morning on that person greets the player: "Good to see you again! We met yesterday."
The words follow their temperament, and an outlaw is glad of nobody. What is on their mind comes after. They know the
player even where the browser has forgotten.

**Word goes round the family.** A day after a meeting, parents, children, brothers, sisters and spouses in the same town
have heard: "You must be the traveller my sister Ana Vale spoke of." The family of an outlaw the player has slain holds it
against them for good, met or not, and the plate says so, but only if they know: see
[what a killing leads to](combat-2026-12-30.md#what-a-killing-leads-to).

**They can be talked to,** where the player has turned it on in Settings: see [talking to townspeople](townsperson-talk-2026-12-31.md).

**After sleep.** While the player sleeps the simulator runs, and the town takes its people as they are in the morning: see
[sleep and the World Simulator](sleep-and-simulation-2026-12-31.md).

**Fallback.** Until a town's file arrives, and for any town the export does not cover, the
residents are the cosmetic ones, exactly as before.

## Settings

The `worldSim` section of `config/exploration.yaml`:
- `enabled`: turns named residents on or off.
- `path`: where the export lives, under `public/` (default `world-sim`).
- `nameplateMeters`: how close the player must stand to see who someone is.

## Cost

It adds no walkers, models or draw calls: the same resident slots, models and LODs. The
per-frame work is a scan of up to 32 walkers for the nameplate; the DOM changes only when
the nearest person changes. Each town file is fetched once on approach (11–25 KB for the
pilot).

## Not yet

- Friends of somebody the player has met do not hear of it.
- Simulated homes are not matched to the game's houses.
- Residents above ground do not follow a time of day. Those in cities and holds below do.
- Outlaws are in the bandit camps, not in town: see [bandits with a name](wildlife-and-bandits-2027-01-01.md#bandits-with-a-name).
- People are named in the 79 towns with a city or a hold below: all 62 of Umbra'kor and the 17 dwarven ones of Stonehold.
  The other 423 keep cosmetic residents. `scope` of the scenario in `config/sleep.yaml` says which towns are covered.
