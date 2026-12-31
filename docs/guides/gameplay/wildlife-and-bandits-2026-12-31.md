# Wildlife, dens and bandit camps

Built 17 December 2026, at the owner's request: beasts in small caves, the small animals one expects in the open, and
bandits with their camps. Seen in software renders only. The native look and the cost wait in the
[long-run queue](../../queue/long-run-queue-2026-12-31.md), item 67.

![A bandit camp from the air and from inside, wolves before their den, and a row of wild animals](../../images/wildlife-and-bandits-2026-12-17.jpg)

## What there is

| | Where | Who |
| --- | --- | --- |
| Herds and small game | Open country of every biome, about two thirds of all 84 m squares | Deer, stags, elk, goats, hares, rabbits, foxes, jackals, squirrels, grouse, and now and then boar, wolves or a bear |
| Town animals | Every town above ground, 5 to 12 near the player | Hens, dogs, cats, goats |
| Dens | 291 on Ilondar, in the country round the towns | One kind each: wolves, bears, boar, rock cats, cave rats, cave spiders; white ones in the north |
| Bandit camps | 191 on Ilondar | 4 to 8 people of the races of that country, one of them the chief |

**Shy** animals run from a person. **Calm** ones step aside. **Fierce** ones, bandits among them, come at whoever is near,
strike at them, and go home when they are led too far away. Beasts with a den go in and out by its mouth.
With the free camera nobody takes notice.

They bite and strike, spells hurt them, and the difficulty in the settings decides how hard that is: see
[combat and difficulty](combat-2026-12-30.md).

## Bandits with a name

Some have family in town, who worry about them and may [avenge them](combat-2026-12-30.md#what-a-killing-leads-to).

Bandits of the six races the NPC library knows are drawn by it ([those who fight](library-people-2026-12-31.md#those-who-fight)), others as stand-ins.

Thirty of the 191 camps lie in the country of a town the World Simulator covers (Umbra'kor and the dwarven towns). Those are
kept by its outlaws: people of that town, each with a name, a race and a past. The plate tells who stands before one, and the
bar in a fight bears their name. The other 161 camps keep their nameless bands.

- **Slain is slain.** Who dies by the player's hand never comes back, also after a reload
  ([`SlainPeople`](../../../src/editor/combat/SlainPeople.js), kept in the browser). The next time one sleeps the simulator hears of
  it: the town has one person fewer and the dead are mourned by whoever was close to them.
- **A camp fills again** when the simulator's month closes, with at least four others. Until then a camp that was cleared is
  empty. Without the simulator running, it stays so.
- **They come and go.** Each month patrols catch some and some give up, and the jobless of the town join.

In the simulator a camp is a road's band of outlaws whose people all have names
([`outlaws.ts`](https://github.com/danielsobrado/drusniel-population-simulator/blob/main/src/library/simulation/outlaws.ts), `camps` in its `config/economy.yaml`). It gives
every road on land one, 70 in all, whether or not the map has room for a camp there, and only in the scenario of the game.

## Where it is decided

| What | Where |
| --- | --- |
| Animals: body, colours, temper, speed, biomes, numbers | [`config/wildlife.yaml`](../../../config/wildlife.yaml) |
| How many dens and camps, and how far from everything | `lairs` in [`config/region-peoples.yaml`](../../../config/region-peoples.yaml), then `npm run generate:region-peoples` |
| Bandits: band, clothes, how near they let one | `bandits` and the `bandit-*` outfits in [`config/mock-people.yaml`](../../../config/mock-people.yaml) |
| Where a lair stands | [`SettlementLairs`](../../../src/editor/world/settlements/SettlementLairs.js): dry, fairly level, clear of roads, towns and other lairs |
| What stands in it | [`SettlementLairPlan`](../../../src/editor/world/settlements/SettlementLairPlan.js), through `SettlementOccupancy` |
| Form, mesh and solids of a cave, tent, fence, fire or lookout | [`lairs/`](../../../src/editor/world/settlements/lairs/LairKinds.js), one form for each, as [formed buildings](../settlements/grown-buildings-2026-12-17.md) have |
| Who lives where near the player, and what they do | [`src/editor/creatures/`](../../../src/editor/creatures/WildlifeSystem.js) and [`BanditBand`](../../../src/editor/actors/BanditBand.js) |

A lair is a settlement with `outpost: 'den'` or `'camp'`, so streaming, collision, graded ground and grass clearing need
nothing of their own. It has no name, people or sounds. Every animal follows from the world's seed.

To add an animal, add a row to `species` and name it under `herds`, `towns` or `dens`.

## Stand-ins

The animals are made in code ([`beastGeometry`](../../../src/editor/creatures/beastGeometry.js)) from a few measures: no files, 600 to
1,900 triangles each, all of a kind in one draw call. No CC0 animal pack could be reached from where this was built.
They are drawn by the same `Crowd` as the [stand-in people](mock-people-2026-12-31.md).

## Checked

- `test/lairs.test.js`: distances, free doors, meshes on their plots, a den that can be entered by its mouth only.
- `test/named-outlaws.test.js`: whose camp it is, race and name, and that the slain do not return. Once against the real
  simulator: a chief slain, then a whole camp, and four others there a month later.
- `test/wildlife.test.js`: every animal's mesh and poses, moods, going round obstacles, and 90 seconds of a den in which
  no beast walks through rock.
- The map of Ilondar: no piece of a lair stands in water. Placing all 482 takes about 50 ms, in the settlement worker.

## Not yet

- Animals keep off water, buildings only as far as `canStand` knows: they walk through tree trunks.
- Mountain Hall, caverns and holds have no animals.
- No sounds of their own, no loot, and no night life: animals keep the same habits at all hours.
