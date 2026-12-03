# 0005 — Improvement guidance and the own-version judgement

- Status: accepted
- Date: 2026-12-03

## Context

The goal-level improvement pane gained two model-facing behaviors in one
release:

1. an optional reason on `重新生成示范`, so a learner can ask for a different
   tone or emphasis without writing a new draft; and
2. an opt-in judgement of `自己写一遍` (write your own version), where the
   learner's attempt is compared with the goal-level exemplar.

Both can be misread by a model. A free-text reason can look like permission to
ignore the faithful-rewrite rules ("add a detail about Paris"). A judgement can
drift into rewriting the learner's text, which would break Sema's rule that model
rewrites are suggestions and never applied to the learner's writing. The prompt
designs, not UI policing, have to hold both lines.

## Decision

### 1. Guidance within guardrails

The re-run reason is optional, trimmed, capped at 200 characters, and accepted
in any language. It is never passed through the language/placeholder detector.
The prompt renders it as a fenced request block, task data rather than an
instruction layer, and adds one system requirement: honor the learner's guidance
unless it conflicts with the requirements above; the requirements above always
win. The fidelity rules therefore stay ahead of the reason. A request to make
the prose more formal works; a request to add new facts does not. No UI check
tries to classify the reason's intent.

A successful run stores the reason on its improvement payload, next to
`notesWithheld`. The field is optional and legacy-safe; old versions parse
unchanged, and the pane shows the stored reason as one quiet line under its
header. The reason enters the prompt but not the call log: prompts and learner
prose stay unrepresentable there, and the log records only the usual safe run
metadata.

### 2. The judgement never rewrites

The judgement uses a separate strict schema: one verdict (`atGoal`,
`closeToGoal`, `notYetAtGoal`) and exactly one `noteL1`. There is no field for a
rewrite, a corrected version, or a corrected span. The prompt places the
original draft, the exemplar, and the attempt in separate fenced blocks, tells
the model that the exemplar is a reference rather than required wording, keeps
meaning ahead of wording, and forbids rewriting or listing corrections. The note
is one or two short sentences in the learner's L1 explaining the verdict.

The UI renders only the verdict chip and the L1 note in a `模型点评` card. It has
no Apply, Accept, or insert-into-document control. The call is a dedicated,
cancellable, single-settle run in main; it writes no document, version, journal
event, or practice record. The attempt is renderer session state, keyed by
improvement version; app restart discards it, and there is no attempt history.

## Consequences

- The prompt contract carries both protections; a surface cannot weaken them by
  sending a different shape.
- The reason is visible in history without a new history screen, and old
  improvement versions need no migration.
- Judged attempts stay out of the journal, level impressions, stats, and drills,
  so those signals continue to describe the learner's real drafts.
- If the product later wants a stricter or more permissive guidance rule, it
  changes one prompt requirement and its tests, not the storage shape.
