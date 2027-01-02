# Draw census: which materials cost the most to draw

`npm run qa:draw-census` walks into a town, counts and times every draw the renderer sends, and ranks what merging draws could
save. It is for frames that wait for the processor; for the graphics card use the GPU timings of the [performance QA](perf-qa-2027-01-01.md).

```sh
npm run qa:draw-census                      # Hatleham: serves the game, two clean and two counted runs, prints the ranking
npm run qa:draw-census -- --burg 18         # another town
npm run qa:draw-census -- --null-gpu        # no graphics card needed, see below
npm run qa:draw-census -- --read <folder>   # prints earlier runs again
```

It opens browser windows that have to stay in front, so on the user's PC it waits in the [queue](../../queue/long-run-queue-2027-01-02.md).
Runs and `summary.md` go to `tmp/draw-census/<time>/`. The route, the order of runs, the limit of 1 ms and the owners are
[`config/qa/draw-census.yaml`](../../../config/qa/draw-census.yaml).

## What the numbers are

- **Draw:** one call of three's renderer. **Command:** one draw call of WebGPU; an indirect draw can hold many.
- **ms:** the processor time of a draw without the scenes that are rendered on its way (passes, shadows). A draw's first use,
  which builds its shaders and buffers, stands apart as "first use".
- **Stages:** the steps of a draw (`DRAW_STAGES` in `drawCensusConstants.js`). `encode` is the part that hands commands to the browser.
- **At most:** every draw of a group but one costs nothing. **Likely:** the commands stay, as with the indirect offsets of `SettlementDrawGroup`.
  Both are estimates; neither counts the work of the merge itself. Blended draws are sorted and never counted as mergeable.
- **Owner:** what one change in the code could merge, by the start of family names.
- Counting slows a frame. Take the pace from the clean runs and only the shares from the counted ones.

`?drawCensus=1` with any `?qa=` route adds the raw counts to the report as `drawCensus`. Without it nothing is wrapped and nothing is counted.

## Without a graphics card

`--null-gpu` gives the page a WebGPU device that accepts every call and draws nothing (`scripts/lib/null-gpu.mjs`). The game then
streams, culls and sends the same draws, so counts, kinds and groups hold. Times are of that machine and lack the browser's own cost
of commands: use them to compare kinds of draw, never as frame times. `QA_BROWSER_PATH` names a browser where Playwright's own is missing.
