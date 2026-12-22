# Prompting strategy for Astra and implementation agents

Date: 2026-12-12. This is a practical workflow, not a rigid system prompt. Use the best available reasoning model for architecture and independent review, and a capable coding agent for implementation.

## Primary guidance
- [OpenAI reasoning guide](https://developers.openai.com/api/docs/guides/reasoning) and [reasoning best practices](https://developers.openai.com/api/docs/guides/reasoning-best-practices): clear outcome, real constraints, explicit deliverables; avoid prescribing every intermediate step or asking for chain-of-thought. Give the model space to reason.
- [OpenAI prompt engineering](https://developers.openai.com/api/docs/guides/prompt-engineering): distinguish context, instructions and desired output; use clear boundaries and grounded examples where helpful.
- [Using Goals in Codex](https://developers.openai.com/cookbook/examples/codex/using_goals_in_codex): define verifiable success and blocked stop conditions for sustained tasks; use the actual thread and repository evidence.
- [Iterating development workflows with Codex](https://developers.openai.com/cookbook/examples/codex/iterating-development-workflows-with-codex): separate goals, prompts, verification evidence and improvement ownership.

## Applied strategy
1. Lead with the vision and actual reference images. Supply Daniel's original screenshots to Astra alongside the repo files if accessible. Do not rely on a verbal summary alone when assessing look and feel. The original images are not stored in this repository; no external rights are assumed.
2. Ask for independent diagnosis and architectural choices before suggesting implementation details. Label prior research as hypotheses. Request strong alternatives and the observations that would disprove the favored approach.
3. Establish measurable outcome contracts, not exhaustive instructions. Preserve a high visual bar and performance floor; distinguish actual requirements from suggested metrics and let Astra improve the evaluation design. Avoid overlong prompts repeating repository rules.
4. Use progressive context: a compact initial prompt points to research and repo code; each subsequent worker prompt includes only the approved task, exact baseline and relevant evidence. Use versioned plans and results instead of relying on conversational memory.
5. Separate planner, implementer and reviewer. The reviewer should inspect the actual diff, raw captures and timings, look for counterexamples, and be free to reject its own original plan.
6. Close the visual iteration loop: render actual engine -> inspect matched captures and movement -> identify the largest visual defect -> implement a focused change -> re-render -> compare quality and performance. Prefer a small number of high-value experiments to adding effects indiscriminately. No generated concept art as proof of output.
7. For performance, compare complete frame times and tails on real hardware rather than cherry-picked GPU passes or average FPS. Test cold entry, fast camera turns and exit, repeated visits and world regressions. Use the existing hardware run queue. Report missing evidence as missing.
8. Keep the next worker task bounded and reviewable. If evidence suggests a pivot, update the plan; don't continue simply because a phase was originally listed. Iterate until approved quality and performance are both met or a concrete blocker is identified.

No prompt can guarantee a particular model's output quality. The real acceptance mechanism is the evidence-led review loop. Use high reasoning effort where supported for architecture and difficult reviews; do not assume any specific model is available on an account.
