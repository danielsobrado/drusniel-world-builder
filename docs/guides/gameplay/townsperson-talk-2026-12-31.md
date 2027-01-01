# Talking to townspeople

The player can talk with anybody the World Simulator names, one person at a time. A language model that runs in the player's
own browser speaks for them ([WebLLM](https://github.com/mlc-ai/web-llm), which is built on Apache TVM). There is no server and no
key. It is a trial and a player's setting: **off until they turn it on**, because the model is heavy.

## What the player does

1. **Settings › Gameplay › Talk to townspeople.** The row gives the size of the download and what it takes on the graphics card.
2. Stand beside somebody with a name. Their nameplate now reads **E Talk**. In a doorway or at a way out, E stays with the door.
3. The first time, the panel says what will be downloaded, how large it is and from where. Only **Download and talk** starts it.
4. Type and press Enter. The person stands still, faces the player and answers in one to three sentences.
5. **Escape** or **Close** ends it.

Once the setting is off again, a button there removes the download.

## The rules

- **It only talks.** The model gets the facts below, the rules and this conversation. Its words are shown as plain text and go nowhere
  else: not to the simulator, a save, the player's memory of people or a command. The conversation is gone when the panel closes.
- **Allowed facts only.** The library's `personFacts` names each field it reads: name, age, sex, people, town, trade, workplace, household, mood, what
  is on their mind, introduction, greeting and what the player is to them. Records can hold secrets, such as a plot, so never pass a
  record on whole. A new fact is a line there, and has to be something the person would tell.
- **Nothing loads unasked.** The library comes with the worker, and the worker starts only for a conversation the player has agreed to.
- **Closing frees everything.** The worker ends, and the model's graphics memory with it. The next talk loads the model again from the
  browser's store. Closing the panel, another overlay (sleep, map, bag), the person or the town being gone, the setting going off, a
  model that fails or says nothing for `reply.stallSeconds`, and leaving the game all do it.
- **Where it cannot run,** the nameplate works as ever and adds "Talk isn't available here". That is a browser without WebGPU or a
  graphics card without the features in `model.features`.

## The pieces

| Piece | Role |
|---|---|
| `@drusniel/population-simulator/talk` | The talk itself, shared with that library's lab: `TALK_CONFIG` (model, sizes, limits, prompt and words), `TalkSession` (one conversation), `talkMessages` and `personFacts` (the prompt), `TalkStore` (the setting and the download) |
| `@drusniel/population-simulator/talk-worker` | The model in its worker, the only place that names `@mlc-ai/web-llm` |
| [`config/talk.yaml`](../../../config/talk.yaml) | The key |
| `src/labs/talk.js`, `talk.worker.js` | The way to both from the game; starts that worker |
| `src/editor/talk/TownspersonTalk.js`, `TalkPanel.js`, `TalkSettings.js` | The game's side: nameplate, key and overlay; the panel; the row in Settings |

To change the talk itself, change it in the library's repository and move the pin in `package.json`. `@mlc-ai/web-llm` has to stay at the
version the library asks for.

`NpcSystem` and `ResidentRoutines` keep an entry with `listening` where it stands, turned to that point.

## The model

**Qwen3 1.7B**, 4 bits a weight (`Qwen3-1.7B-q4f16_1-MLC`). Qwen publishes its open-weight models under
[Apache-2.0](https://github.com/QwenLM/Qwen3). It is the smallest in the library's list that was thought able to keep to a page of facts,
and the library can turn its thinking off.

| Model | Graphics memory, by the library's list | Note |
|---|---|---|
| **Qwen3 1.7B** | 2,037 MB | Chosen |
| SmolLM3 3B | 2,053 MB | Nearly twice the weights to download and to run for each word |
| Qwen3 4B | 3,432 MB | The next to try if answers are poor |
| Gemma 2 2B | 1,895 MB | Google's own terms instead of an open licence |

To try another, change `model` in the library's `config/talk.yaml`. The download's size, about 1 GB, is worked out from the number of weights and has not
been measured. The library fetches the model from Hugging Face and its program from GitHub, at the newest version of each: neither is
pinned.

## Not yet

- No real answer has been seen: the model could not be downloaded where this was built. That is
  [item 111](../../queue/long-run-queue-2027-01-01.md).
- People forget a conversation when it ends, and the simulator never hears of it.
- Nothing checks an answer against the facts. The simulator's
  [Dialogue Lab](../../../world-simulator/docs/07-narration-and-dialogue-2026-12-18.md) does, with a larger model on a local server.
- There is no way to talk on a touch screen.
