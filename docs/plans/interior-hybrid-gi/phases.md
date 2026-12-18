# Candidate phases and worker prompting

These are suggestions to Astra, not an approved sequence or mandatory solution. Merge, split, replace or reorder after inspecting current main and researching alternatives. See the [implementation tracker](implementation-tracker-2026-12-18.md) for current phase IDs, progress and evidence. The goal is the best playable visual result, not completion of a checklist.

| Candidate | Possible outcome | Evidence |
| --- | --- | --- |
| Feasibility / baseline | Identify production interior path, material/geometry deficiencies, exact r187 APIs and GI options | Source audit, supported APIs, risks, chosen experiment |
| Hero scene / art direction | Representative playable fantasy interior, possibly tavern with two rooms, window, hearth and real exterior | Matched poses, physically meaningful materials, collision, baseline and offline reference |
| Lighting experiments | Compare existing vertex approach, PBR plus indirect lighting, probe/lightmap or superior alternatives | Direct/indirect debug images, colour bleed, occlusion, energy accounting, GPU/bake cost |
| Materials, shadows and atmosphere | Refine shading, shadows, local reflections, exposure and participating media together | Feature-by-feature A/B, reference, movement footage, temporal stability |
| World integration | Seamless entry/exit, time/weather/door/light changes, rooms and visibility, reusable quality tiers | Cold/warm movement, no gaps/pops, collision, exterior views, no exterior regression |
| Production scaling | Deterministic room identity, bounded streaming/cache, persistence and recovery; second architectural style | DDC invalidation, resource accounting, cancellation, rebase, teleport, fallback |
| Acceptance | Optimize without losing the flagship look; owner reviews final game output | Matched reference, 1440p hardware A/B, frame-time tails, resource limits, regression tests |

## Worker prompt template

Astra should adapt this to each experiment, keeping prompts compact and outcome-driven rather than specifying every coding step.

- Objective: single observable outcome and why it matters to the user.
- Context: baseline commit, relevant code/skills, prior evidence and reference captures.
- Boundaries: actual repository constraints, dependency or feature decisions that are settled; distinguish suggestions from requirements.
- Freedom: choose the best implementation within scope; flag contradictions, propose better options and record important decisions.
- Success: explicit visual, functional, performance and regression acceptance criteria appropriate to this phase, fixed fixture and reproducible verification; no score inflation or lowering target to pass.
- Deliverables: working code, tests, real screenshots/reports where permitted, commit SHA, actual command results, limitations, rollback and recommendations.
- Stop: after the assigned phase, or document blocker and preserve fallback. Never silently skip a failed gate. Hardware tests require existing long-run queue/owner authorization.

## Separate reviewer prompt

Independently assess the worker's latest main diff, reported evidence and raw artifacts against the vision and agreed phase gates. Look for issues missed by both planner and implementer; compare images at matched pose/exposure, evaluate composition and physical plausibility, inspect frame-time tails and total cost, not just averages or shader-only metrics. Verify code paths and failure handling. Identify the highest-leverage improvements, question previous assumptions, and recommend accept, revise, pivot or block with evidence. Produce the next focused worker prompt only when appropriate. Keep unresolved gates visible; do not claim hardware acceptance from static tests.

## Handoff rule

Astra owns architecture and revisions; worker owns implementation; owner approves flagship visual/performance evidence and production enablement. Maintain a status log with exact source and worker SHA, gates PASS/FAIL/BLOCKED/NOT RUN, evidence paths, decision and next permitted action. No overlapping writes to shared main. No GitHub Actions. If agents cannot delegate through tools, use copy-ready prompts manually.
