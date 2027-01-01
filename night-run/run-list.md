# Night run of January 1, 2027

Item 110 and every other waiting switch and test of `docs/queue/long-run-queue-2027-01-01.md` that can run with nobody at the PC. Everything lies in this
folder, on the branch `claude/project-thread-1izmuw`, which is never merged into `main`.

## Start

In a PowerShell window (5.1 or 7), in the game's folder, in the evening:

```powershell
git fetch origin claude/project-thread-1izmuw; git show FETCH_HEAD:night-run/start.ps1 | Out-String | Invoke-Expression
```

- It makes a copy of the game beside that folder, `dwb-night`, installs its packages there with `npm ci`, and opens the test browser once, unseen. What is missing shows at once.
- At 11 PM in Dubai it takes the newest `main` as the one commit for the whole night, and begins. After 11 PM it begins at once.
- It commits nothing, changes no setting, and leaves the game's own folder alone. While its window is open, the screen stays on.
- Leave that window open, the PC unlocked and plugged in, and other programs closed: no game, build, language model or browser.
- It ends by itself when all is done, or at 8:15 AM. Stopped or closed, the same line goes on where it was.
- To end it early: Ctrl+C, or an empty file `STOP` in the results folder.

For a trial of one short run of each kind, at any hour: `$env:NIGHT_RUN = 'trial'`, then the line above. The line alone is the night again.

## Results

`dwb-night/tmp/pc-run/<commit>/summary.md`, written again after every run: pass, fail, "check" or "says nothing" for each comparison, with the reason. It is the one file to send,
and the last line in the window is its full path. `numbers.md` beside it holds every number, and there are a report and a log for each run, and the pictures. `dwb-night/tmp/night.log` says what ran when.

## Order

Off is without the switch, on is the game as it is, both at the one commit. `node night-run/night.mjs <commit> --list` shows every run with its address.

1. Two runs to warm up.
2. **110**, reads from the graphics card: town, forest, coast, and a control that must see some.
3. **110**, all twelve switches together, eight runs at each of the three places.
4. **110**, each switch alone where it acts. Then graphics card and compute times.
5. **100** hidden streets; **103** walking view, and its evening air at 20:00; **104** grass; **105** trees; **108** plants; **109** all of these.
6. **107** library castles, which are not in the game yet; **92** the second visit to a town; **85** saving of finished pages, and after a reload; **91** kept people.
7. **112** lit rooms; **114** the flicker check, 120 minutes, and its remaining scenes at the very end if the night has time; pictures for **104**, **105** and **102**; **103** part by part; **74** the bird crash, twelve runs.

## Limits

Noise is the largest spread within one arm, and at least 1 %. Runs whose window lost the focus, or whose world did not finish loading, are done once more, else left out. So are runs during which something else used the graphics card. The night waits 90 minutes at most for the card to be free;
after that it goes on, and `summary.md` names the runs to distrust.

| Item | Pass |
|---|---|
| 110, reads | none at three places, and some in the control |
| 110, together | frame p95 falls by more than the noise, in both halves too, and submission p95 by 15 % or 1 ms. Slower at p50 or p95 fails |
| 110, alone; 91 | not slower than the noise at p50 and p95. The switch's own counter must be above 0, otherwise it says nothing |
| 110, graphics card | dearer without slower frames is the price of the change: to look at, no failure |
| 100 | GPU p50 falls by more than the noise, frame p95 does not rise |
| 103, 104, 108, 109 | GPU p50 at most 0.6, 0.2, 0.3 in town and 0.2 on land, and 1.5 ms higher, frame p95 within the noise |
| 105, 107 | GPU p50 and frame p95 within the noise |
| 92 | the second visit settles sooner, and a mesh from disk takes under 100 ms |
| 85 | no page lost, more saved, not slower; after a reload more pages from disk and less building |
| 112 | every room refined, GPU p95 at most 2 ms higher, 60 FPS, no new error |
| 114 | its own test passes, every scene was checked, and none has a fault. Faults are to look at, in its `index.html` |
| 74 | no `UniformArrayNode` error in twelve runs, and birds in one of them |

Looks are for Daniel's eyes. A failed comparison has two or three runs to a side: repeat it before a switch goes off for good.
Do not compare with numbers from before January 1: three.js 0.188 times frames differently, so the old baseline 2bb53060 is left out.

## For a Claude session that reads this

Nobody answers at night. Do not start a second run beside this one, commit nothing, push nothing, change no default. Read `summary.md` in the morning and report a line for each item, 110 first.
