# Flicker check: z-fighting, shimmer and popping in any scene

`npm run qa:flicker` opens the game's scenes one after another and reports the three faults separately, each with its scene,
camera, severity and pictures. It does not judge frame time; that is the [performance QA](perf-qa-2027-01-01.md).

```sh
npm run dev                                        # in another terminal
npm run qa:flicker -- --list                       # every scene it knows
npm run qa:flicker                                 # all of them
npm run qa:flicker -- --only "house-*,town-*"      # chosen ones, * for any letters
npm run qa:flicker -- --resume                     # go on with a run that was stopped, at the same commit and settings
npm run qa:flicker -- --quick                      # fewer frames, for a first look
npm run qa:flicker -- --self-test                  # does the tool itself still see what it should?
```

Without a GPU, `--software-gpu --size 640x360 --quick` draws on the processor: fine for the self-test, minutes for one location. `QA_BROWSER_PATH` names a browser where Playwright's own is missing.

The report is `tmp/flicker/latest/index.html` (`--out` for another folder), with the same in `report.json`. Faults do not make
the command fail; a scene that could not be opened, or a failed self-test, does. All settings are
[`config/qa/flicker.yaml`](../../../config/qa/flicker.yaml).
Each scene's name there opens a picture of the view, so a clean result can be seen to be of the right place.

## Scenes

Nothing is listed twice. The check takes every row of `config/screenshots.yaml`, every pose of every showcase location
(`config/qa/location-light.yaml`, or the location's own entry where it has none), and the street, doorway and room of each
kind of building in `buildings`. A new row in those tables is checked from then on.

## How it tells a fault from what should move

The tool owns the page's clock: no frame runs unless it asks for one, at the time it says. Wind, water, fire, people and
weather all follow that time, so they stand still when it does. A view that comes out blank is reported as a failed scene, never as a clean one.

| Fault | What is compared | Why only the fault shows |
|---|---|---|
| Z-fighting | The same held view with another near plane, and slid by a hundredth of a pixel | Both round depth anew without a visible move, so surfaces in one plane trade places over whole patches. A patch counts only where the near plane alone, which moves nothing at all, changes pixels too |
| Shimmer | The same held view, slid by one pixel in five steps | A surface or an edge goes from one colour to the next once. Detail finer than a pixel comes and goes |
| Flicker while standing still | The same held view, drawn several times | Nothing may change at all |
| Popping | Each frame of a slow walk and a turn with the one before, allowing for movement | What moves stays busy for many frames. A pop is one busy frame where the frames and tiles around it are calm |

What the renderer changes by itself in a held view is measured first and taken off the first two. A patch that fights is not
told again as shimmer.

## Where it can be fooled

- **Shimmer is a matter of degree.** Thin grass and far leaves always crawl a little; `detect.shimmer` decides how much is a fault.
- **Things cut by the near plane.** Another near plane uncovers a little more of a wall the camera stands in, which reads as z-fighting.
- **Intersections.** Where two surfaces cross, a thin line may count as z-fighting. It is small; a shared plane is a patch.
- **Near things on a walk.** Close by, everything moves too far between frames to compare, so a pop there, or right beside
  something that sweeps past, can be missed.
- **The distance of z-fighting.** Planes a few millimetres apart fight only from afar. It is seen where the pose is that far away.
- **Something that starts or stops at once** and is meant to, like a bird taking off or a lamp being lit, reads as a pop.
- **Rare and slow flicker.** With the clock held, what depends on time, like a light refreshed every second, does not show while
  standing still. On the walk it does only if it changes in one frame.
- **Places.** It sees what its poses and short walks see. A fault behind the next corner needs a row of its own.
- **A small picture** makes far boards and bars thinner than a pixel. Look again at 1280x720 before calling a shimmer real.
- **The short walk of `--quick`** is little more than a metre, so it says next to nothing about popping. Judge popping by a full run.
- **Streaming pops** depend on the machine: a slower disk or GPU shows more of them.

## Trying it on a fault

`--plant zFighting,shimmer,popping` puts faults made on purpose before the camera of any game scene. Use it to see whether a
change of the thresholds still finds them there.

## Code

`scripts/run-flicker-qa.mjs` runs it. In `scripts/lib/flicker/`, `frame-clock` holds time, `flicker-probes` takes the
pictures, `flicker-detectors` judges them (pure functions, `test/flicker-detectors.test.js`) and `flicker-report` writes the page.
Scenes are staged by `scripts/lib/qa-scene-stage.mjs`, which the reference screenshots use too. A page that is not the game can
be checked by giving it `window.__flickerView`, as `scripts/fixtures/flicker-stage.mjs` does.
