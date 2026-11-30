# 0003 — Infer resolved revisions, and let the visible workspace own the action

- Status: accepted
- Date: 2026-11-29

## Context

A local review at `2026-11-29T12:00:53Z` failed as
`invalid-revision-missing-prior-issue`. The prior report had one issue whose
quote was `entered in that morning`; the new draft said `walked in that
morning`. The exact quote was gone, but the model omitted the prior id from
`resolvedIssueIds`. Main rejected the whole response and the learner saw
`Unusable feedback` even though the draft had fixed the issue.

The studio also derived its docbar action from the remembered review mode,
which is hidden in Writing. Returning from a correctness check could leave
`重新检查` (Check again) in Writing; returning from improvement could leave
`重新生成示范` (Improve to goal level again). The learner could not tell which action
the button would start, and a rehydrated settled run could pop a workspace open
again on return.

## Decision

1. **Infer a resolution from the exact quote.** A prior issue is resolved when
   its exact quote no longer occurs anywhere in the current text, even if the
   model omitted its id. If the quote still occurs and the model neither lists
   the id as resolved nor re-quotes it, the output stays invalid. When the model
   re-quotes the same words without `priorIssueId`, main preserves the prior id
   instead of filing a duplicate. The revision prompt states both rules and asks
   a no-error output to return `issues: []` with every prior id in
   `resolvedIssueIds`. An empty revision settles as `settled-empty` and shows a
   distinct completion notice.
2. **The visible workspace owns the primary action.** Writing shows two
   explicit actions, `检查错误` and `生成目标水平示范`; correctness owns
   `重新检查` (or `查看结果` for unchanged text); improvement owns
   `重新生成示范`. The remembered mode never chooses the button, and the newest
   saved version never seeds it. A run that settles during the current mount may
   open its workspace; a rehydrated settled run is only a read and never
   auto-opens one.
3. **Improvement is complete or it is not saved.** A shared validator screens
   the model text before commit and again before settle: severe unit collapse,
   implausible target length, or teaching-note quotations absent from both
   source and model. Paragraph arrangement is the model's to improve: a
   full-length improvement may combine or split paragraphs freely. Provider
   `finishReason: "length"` is invalid even when the JSON parses. Existing short
   improvements remain in history, labelled incomplete with Copy disabled and a
   regenerate action. A startup migration renames the old `refinement` mode and
   payload key to `improvement` without changing any text, note, id, timestamp,
   goal level, or unknown field; a read-time fallback covers a skipped pass.

## Consequences

- A model omission no longer invalidates a sound revision check, but silently
  dropping an issue whose quote remains is still rejected. The inference is
  conservative: exact substring, no fuzzy matching.
- Report addresses stay stable for surviving and re-quoted issues, so journal
  entries and saved follow-up threads keep pointing at the same issue.
- The docbar has one predictable meaning per workspace. Navigation back from a
  saved result restores state without pretending a new run settled.
- Improvement failures are visible before any version is written. Legacy
  improvements are assessed on read only; their notes and text stay readable.
- The `refinement` -> `improvement` rename rewrites document version names only.
  Journal events and historical logs keep their original values.
- Paragraph arrangement is not a completeness signal. A full-length model may
  combine, split, or flatten paragraphs when its structure is more natural; a
  real content collapse still fails the length guard.
- Prompt composition moves to one versioned base plus a feature task and request
  context, with source prose fenced as data. Safe run metadata may name the
  feature, mode, prompt version, input/output units, and finish reason; prompt
  text, prose, headers, and keys stay unrepresentable in the log.
