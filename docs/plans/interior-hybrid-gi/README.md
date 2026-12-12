# AAA interior lighting programme — start here

Owner: Daniel. Date: 2026-12-12. Status: PLANNING / P0 not executed. Baseline source 9695c9df649ae90a991568360325c4de308a98a2.

Goal: approach the supplied browser GI reference's visual quality in playable medieval fantasy rooms, without replacing our Three.js/WebGPU world renderer or regressing exterior performance. A beautiful tavern is a suggested first fixture; Astra may choose a stronger approach. Target comparable or better perceptual fidelity to the reference, with sustained 60 FPS or better at 1440p on the RTX 4080 as the proposed flagship benchmark. The user wants Astra to act as architect/planner and reviewer; another coding AI executes one approved phase at a time. No GitHub Actions, feature branches, worktrees or uncontrolled GPU runs. Avoid a wholesale renderer rewrite or unnecessary dependencies unless Astra makes a compelling evidence-based case.

## Reading order
- [Research and baseline audit](research.md) — actual source, external references, constraints and candidate approaches.
- [Visual/performance acceptance](acceptance.md) — evidence and numerical proposals; real hardware gate.
- [Astra orchestration prompt](astra-planner.md) — paste into Astra first.
- [Candidate phases and worker prompts](phases.md) — optional starting ideas; Astra can replace or reorder them.
- [Prompting strategy](prompting-strategy.md) — outcome-driven reasoning guidance, independent review and visual iteration.

Complementary reference: [Room 07 adaptation notes](room-07-reference.md) and the five canonical project skills. Art direction and material craftsmanship are promising early inputs; inspection, books and emissive fixtures are optional future gameplay ideas. Astra selects the best techniques and sequence.

Existing AGENTS.md, CLAUDE.md, canonical skills, docs/perf-qa.md and long-run queue rules take priority. Start each session by updating main and checking current code, never blindly apply stale paths. Preserve existing pending work; do not stash/revert another agent's edits. Each approved phase commits to main and pushes non-force; planning documents alone are not authorization to run expensive GPU work. Use YAML for parameters, small SOLID modules, explicit resource ownership and structured diagnostics. No feature is production-ready just because code compiles.

## Operating loop
Astra: inspect -> plan -> issue a single worker prompt with exact input commit, file scope, tests, acceptance and rollback -> worker implements and reports -> Astra independently audits diff/evidence -> owner approves visual/hardware gate -> next phase. If agents cannot run each other, produce copy-ready prompts and wait for actual worker evidence; do not simulate tool execution. Parallel research or review is fine; avoid overlapping writes to shared main. Baseline and candidate captures should be frozen from exact revisions using approved QA procedure, not new worktrees.

Track phases in a new status/evidence log under this directory when P0 begins. Each phase records source commit, worker commit, evidence paths, PASS/FAIL/BLOCKED/NOT RUN for each gate, open defects, owner decision and next permitted phase. Astra is free to challenge and redesign the architecture, phase sequence, technical choices and evaluation approach. Treat our technical suggestions as hypotheses, not mandates; explain significant changes and never lower the flagship quality bar merely to claim success.

Non-goals: global real-time path tracing, all buildings receiving unique GI immediately, replacing the whole game, industrial scene reproduction, new gameplay systems, or adding expensive effects just for screenshots. Art assets must be original or documented compatible licensed sources.
