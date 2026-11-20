---
id: '04'
title: Feedback-on-writing UI patterns
type: research
status: closed
claimed_by: 'research subagent'
blocked_by: []
created: 2026-11-19
---

## Question

How do writing-feedback products present feedback to a writer, and which
patterns fit Sema? Investigate Grammarly, DeepL Write, LangCorrect, and at
least one tutor/journal service: inline mark style and density, hover vs
click, explanation and suggested-fix display, movement between issues, apply
flows (and what Sema must not copy — the app never auto-applies a rewrite),
tone/level placement. For each pattern, state the adaptation Sema needs
(span-based issues, explanations in the user's L1, one red feedback colour).

## Resolution

[Full report](../research/feedback-ui-patterns.md).

The patterns that transfer: two-way span ↔ card sync; an ordered review queue
with counter (move the inspector, never the caret); a card whose collapsed
state is category + quote + suggested fix and whose expansion holds the
`explanationL1`; the `~~quote~~ → fix` diff rendered inside the card and Copy
as the only action (plus optional span selection) — never Accept; two-tier
marks with a "show all" visibility control (one saturated active issue,
hairlines for the rest); category as a typographic label, never a hue;
`estimatedLevel` only as a delayed whole-text impression in the summary, never
per card; a journal-backed "seen N×" chip on the card. Do not copy: accept /
bulk-accept, whole-text improved panes, multi-hue underlines, hover-only cards,
parallel correction passes, naturalness scores. Confidence/severity has no
contract field today — gating must stay UI-level unless the shared schema
changes.
