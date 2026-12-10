# CODING_STANDARDS.md — Sema

Judgement calls for the review axis (`code-review` skill, Standards). Read at
review time, not during implementation. Mechanical rules — import bans, format,
types — live in ESLint, Prettier, and CI; they are not restated here. Each
standard below exists because its violation reached a fix commit.

## Existing local state

A reinstall keeps local data, so a change to any persisted shape (connections,
documents, journal events, saved topic batches, settings) is only half done
when the forward path works.

- Existing userData is reconciled on read or upgrade: legacy files load,
  migrate, or filter at read time instead of breaking or being silently
  rewritten. Filtering corrupt rows at load (the at-cap topic batch, ADR 0006)
  is the pattern.
- A regression fixture seeds the pre-fix shape and proves it still opens.
- Forward-only code — correct for new installs, broken for upgrades — is a
  defect, however clean the diff looks.

## Scrolling and surfaces

The contract lives in the scroll comments of
`packages/app/src/renderer/src/styles.css`; this is its review summary.

- The document never scrolls: both roots are `overflow: clip`, and every
  surface scrolls in its own inner column. A 1px chrome overflow paints a
  window-edge scrollbar strip — assert against it.
- Never ship an OS-default scrollbar and never add `scrollbar-width: auto`.
  Reuse Paper's one global treatment (slim solid thumb, transparent track, ink
  on hover, thumb hidden at scroll edges); the quiet-scroll opt-out is the one
  scoped exception, for surface-filling columns.
- Scroll position is state: editing one pane must not move another's.

## Wire schemas and structured output

- Every structured-output call goes through the `createObjectStream` seam in
  main (`llm/wire-schema.ts`). A call that passes a raw Zod schema to the
  adapter bypasses the seam and is a defect.
- String `maxLength` never reaches the wire (ADR 0006): some endpoints enforce
  it as a generation cap that hard-cuts text mid-word with finish reason
  `stop`. `minLength` and `maxItems` are safe. Length caps are app-side Zod
  validation only.
- Model-authored text exactly at its cap reads as a silently cut answer —
  drop or reject it like a duplicate, at finalize time and at load time.

## Async runs and cancellation

- A run settles exactly once. Cancel racing completion must not overwrite a
  settled result or failure; a cancel that loses the race keeps the settled
  outcome.
- A restarted or re-judged run is judged against the goal stored with the
  attempt, not whatever the surface currently shows.
