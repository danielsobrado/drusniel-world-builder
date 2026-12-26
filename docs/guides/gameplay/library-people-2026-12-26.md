# People from the NPC library, on trial

Built 26 December 2026. In the towns on trial the residents are made by
[`@drusniel/procedural-npc`](https://github.com/danielsobrado/drusniel-npcs) in place of the
[stand-ins](mock-people-2026-12-18.md). It is off; `?libraryPeople=1` turns it on for a visit. What it costs is not measured yet: item 86
of the [long-run queue](../../queue/long-run-queue-2026-12-26.md).

## Settings

The `libraryPeople` section of [`config/exploration.yaml`](../../../config/exploration.yaml):

- `enabled`, and `towns` by name (Hatleham, a port of Lumeshire where 36 people live in the streets);
- `bodies`: how many different bodies a town has at most. Each costs up to two draw calls;
- `simplerMeters` and `pictureMeters`: where a body gets simpler, and where people become pictures.

## How it works

| Piece | Role |
|---|---|
| [`castTown`](../../../src/editor/actors/townCast.js) | Gives everybody a race and a trade, as in any town. Here our own villager models are left out, so that all are comparable |
| [`planTownBodies`](../../../src/editor/people/made/planTownBodies.js) | Decides who shares a body: people of one race, sex and trade. Everybody keeps colours of their own |
| [`MadePeople`](../../../src/editor/people/made/MadePeople.js) | One crowd to a town, made in workers on approach and let go with its people. `NpcSystem` moves them as it moves the stand-ins |
| [`npcLibrary.js`](../../../src/editor/people/made/npcLibrary.js) | The only file that imports the library. It is loaded when the first town on trial is near, never at startup |

- The World Simulator's people keep their id, sex and trade; the same person looks the same on every visit.
- Races the library has no body for (gnome, giant, rakhnid, serpent), outlaws and whoever can be fought stay stand-ins, and a
  capital keeps its paladin.
- A country's everyday wear (`hill-kin`, `drow-matron` and the like) is not known to the library. Those people are dressed as a neighbour or a
  matron of that country.
- If the library cannot be loaded the stand-ins stay.

## Limits

- The crowd's mesh uses all eight vertex buffers WebGPU allows. Nothing can be added to it as an attribute.
- People drawn as pictures throw no shadow.
- The canopy's coloured shade (V01) does not reach these people.
- Holds, caverns and animals are not part of the trial.

To take a newer library, change the commit in `package.json` and run `npm install`.
