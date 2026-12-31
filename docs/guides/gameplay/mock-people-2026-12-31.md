# Stand-in people

Built 17 December 2026, at the owner's request: people in every town, hold, cavern and hall until there are models of
them. Seen in software renders only; the native look and cost are item 67 of the
[long-run queue](../../queue/long-run-queue-2026-12-31.md).

Since 31 December 2026 people of the six races the NPC library knows are drawn by [that library](library-people-2026-12-31.md) in towns,
camps and the places below. Stand-ins remain for gnomes, giants, rakhnids and serpents, for animals, and wherever the library fails or is
switched off.

## What they are

- **Bodies** are cut from [KayKit Adventurers](../../../THIRD_PARTY_NOTICES.md) (CC0): 314 KB in all, 2,000 to 2,400 triangles a
  person, no textures. `npm run build:mock-people -- <clone of the pack>` makes `public/assets/people/` again.
- **Races** are built from them by proportion: human, dwarf, gnome, elf, dark elf, goblin, orc, giant, rakhnid, serpent.
  Beards, ears, tusks, spider legs, robes and tools are made in code.
- **Clothes** follow the lore: each trade of `residentProfessions` in `config/visual-identity.yaml` has an outfit, and each
  country its everyday wear.

## Where it is decided

| What | Where |
| --- | --- |
| Races, outfits, everyday wear, bandits | [`config/mock-people.yaml`](../../../config/mock-people.yaml) |
| Which races a town has | `towns` in [`config/region-peoples.yaml`](../../../config/region-peoples.yaml) |
| Who is the simulator's, with a race of their own | [World Simulator residents](world-sim-residents-2026-12-18.md) |
| How many people a place has | `people` of its archetype in `config/instanced-locations.yaml`; `residents` in `config/exploration.yaml` for towns |
| Where they walk below ground, and what they do at which hour | [`locations/residents/`](../../../src/editor/locations/residents/LocationResidents.js) |
| Drawing | [`Crowd`](../../../src/editor/people/Crowd.js): one draw call for all of one look |

## Replacing one with a real model

`castTown` ([`townCast`](../../../src/editor/actors/townCast.js)) decides who is a stand-in: a record whose `kind` begins with
`stand-in:` is drawn by the crowd, any other names a model of `character.roster`. A share of the human villagers and the
paladins of capitals are such models already (`models` in the YAML). Return a model's name for a race or trade there, and
its stand-ins are gone. The holds and caverns have stand-ins only.
