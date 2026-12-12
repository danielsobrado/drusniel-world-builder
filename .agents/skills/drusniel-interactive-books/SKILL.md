---
name: drusniel-interactive-books
description: "Plan readable physical books, journals, maps and spellbooks with bounded lazy-loaded page textures."
---

# drusniel-interactive-books

Adapted from [MengTo/Skills build-readable-3d-books](https://github.com/MengTo/Skills/blob/cca600cf28d1787f155074d1e623317a72bfe113/agent-skills/3d/build-readable-3d-books/SKILL.md), MIT, Copyright (c) 2026 Meng To; see .agents/licenses/MengTo-Skills.txt. Project-specific guidance; no upstream example assets or scripts imported.

Read root AGENTS.md and CLAUDE.md and the relevant project skills before work. Use current code, YAML configuration, existing ownership and QA. Work only in main; no GitHub Actions, unauthorized dependencies or long GPU/browser runs. These are adaptable techniques, not a feature authorization or a prescribed architecture. Follow the interior programme at docs/plans/interior-hybrid-gi/ and report actual evidence and blockers.

## Scope
Use only for an approved gameplay task. Begin with a single book, two distinct spreads and one stable shelf slot; do not generate a library or new quest/inventory system first. Reuse object-inspection and persistence contracts.

## Physical book and reading
- Binding has spine, hinged covers, endpapers and page blocks. Pivot at hinges; remove the book along the shelf normal before opening; restore original parent and slot exactly on return.
- One subdivided turning leaf can approximate paper: pin gutter, bend without stretching, front/back have correct UV direction; keep old and new underlying spreads consistent for forward/reverse motion. Adjust page-block thickness as pages advance. Choose motion duration and geometry resolution by inspection and cost.
- Stable volume/spread IDs; separate displayed from requested spread. Lazy fetch print art/fonts when opened, render readable sRGB print textures, retain current page during load, reject stale completions via revision token, allow retry and release superseded GPU textures. Persist accepted bookmark through existing world/player save ownership if appropriate.
- Use original or licensed lore and artwork. Text must be readable, including narrow viewport or accessible alternate reading view; named previous/next/close controls, keyboard and reduced-motion behavior.

## Evidence
Verify mirrored text, gutter stability, front/back light leakage, rapid double turns, book switch during load, failed asset retry, close mid-turn and return/reopen with bookmark. Measure cold/warm latency, page texture memory and disposal. No extra startup assets for unopened books.
