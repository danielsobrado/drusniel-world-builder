# 11 — Character names by ancestry

People are named by their own ancestry and sex, not by their town. A dwarf born in an elven town has a dwarf's name,
and the members of a household share the family name of its first member's people. The data is
[`config/names.yaml`](../config/names.yaml); the code is `backend/src/world_sim/simulation/people/naming/`.

## Choosing the method

Open-source fantasy name generators take one of two approaches:

| Approach | Examples | Strength | Weakness |
|---|---|---|---|
| Markov chain over example names | [Tw1ddle/markov-namegen](https://github.com/Tw1ddle/markov-namegen-lib) (MIT; TypeScript port [kari/markov-namegen](https://github.com/kari/markov-namegen)), the [RogueBasin Katz back-off article](https://roguebasin.com/index.php/Names_from_a_high_order_Markov_Process_and_a_simplified_Katz_back-off_scheme), Azgaar's own burg names | Sounds like its examples; a new people is a list of names | Small lists mostly hand back their examples |
| Pattern or syllable grammar | [skeeto/fantasyname](https://github.com/skeeto/fantasyname) (RinkWorks patterns), [kesac/Syllabore](https://github.com/kesac/Syllabore), [Mimic-Tools/name-generation](https://github.com/Mimic-Tools/name-generation) | Exact control of structure | Each people needs a hand-written grammar, and output tends to sound generic |

The simulator already used a plain second-order letter chain over Azgaar's culture name bases, the same one that names
its towns. So people's names sounded like place names, and everyone in a town sounded alike whatever their race. It
now uses the Tw1ddle/RogueBasin method, reimplemented here with no new dependency:

- **Katz back-off.** Chains of several orders are trained on the same examples. Each letter comes from the
  highest-order chain that has seen the current context.
- **Dirichlet prior.** A small, equal weight for every letter of the style's alphabet after a seen context, never as
  the first letter, so a name can leave its examples a little.
- **Filters.** Length; never one of the examples; the first two and last two letters must open and close some example;
  no unreadable clusters (`reject`).

For family names a small grammar suits better than a chain, so each style picks its `family.kind`:

- `compound` joins two parts ("Ember" + "delve"): dwarves, gnomes, goblins, orcs, giants and rakhnids.
- `markov` runs a chain over family examples: elves, dark elves, serpents and draconic peoples.
- `culture` keeps the town's Azgaar culture base, so human surnames still carry the local tongue of the map.

## Measured choices

The order and the prior were chosen by sampling every style; they are recorded here so they are not tuned by eye again:

- **Order 2, not 3.** With 20–60 examples per list, an order-3 chain returned one of the examples in 41–96 % of draws.
  Gnome male names were the worst at 96 %, so the pool could not fill. Order 2 returns 4–54 % and stays in style. A
  style with long lists may set `orders: [3, 2, 1]`.
- **Prior 0.0005, not 0.005.** At 0.005 about one name in ten carried a stray letter ("Csaelwen", "Ofornjotd").
- **Pool of 24 per sex and 24 families, per ancestry and settlement.** That covers the 18–41 named people of the pilot
  towns. Every style makes at least 24 distinct names in 120 draws; humans, the majority, have 60 examples per sex.

## Determinism and old scenarios

- Names draw from their own random streams (`{seed}:names:…`), and the old shared-list draw is still made and
  discarded. So who is born, works, marries and migrates is exactly what it was before names by ancestry; only
  the names differ.
- The style is frozen with the scenario's rules (`simulation.people.naming`). A scenario saved before it has no
  `naming` and no `NamePool.styles`, and replays with the shared town lists unchanged.
- A child of an ancestry the town's pool lacks, such as a newcomer's, is named on the spot from its people's chain.
- Caravan masters keep the names given to them on their trade route (`economy/roads.py`, from the town's culture).

## Adding or changing a people's names

Add names to the style's `female`, `male` or `family` lists in `config/names.yaml`. Write them for Drusniel: never
copy names from other games or books, because the chain then reproduces their feel and their pieces. Then run
`npm test` (backend); `tests/test_names.py` checks that every ancestry still makes enough distinct names within its
length. Write the people again (`uv run python -m world_sim.cli.game_people` in `backend/`) if the committed game export
should show the change.
