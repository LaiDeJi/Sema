# 0006 — Wire schemas never carry string `maxLength`

- Status: accepted
- Date: 2026-12-05

## Context

Sema's structured-output schemas cap model-authored strings (`TOPIC_PROMPT_MAX`
1200, `FEEDBACK_SUMMARY_MAX_CHARS`, `IMPROVEMENT_TEXT_MAX_CHARS`,
`DISCUSSION_TEXT_MAX`, and others), and every surface re-validates the terminal
object with its own Zod schema. Passing the Zod schema to `streamObject` made
the AI SDK emit those caps as JSON Schema `maxLength` inside
`response_format.json_schema`.

The opencode Go endpoint (deepseek-v4.1-flash) enforces `maxLength` as a
**generation cap**: it hard-cuts the string at exactly the limit, finishes with
`stop` rather than `length`, and can end mid-word. Sema's finish-length guard
therefore never fires, Zod `.max()` accepts a string that is exactly at the cap,
and the corrupt text is persisted. The "Extra Change" batch showed two
1200-codepoint briefs ending in degenerate tails (`a.cle`, `its.ns`); the third,
at 1198, was complete.

## Decision

1. The shared `createObjectStream` seam converts the incoming Zod schema with
   `z.toJSONSchema` once per call, deletes `maxLength` from every string node,
   and passes the result through AI SDK's `jsonSchema` wrapper. It strips only
   `maxLength`: `minLength` cannot truncate, and `maxItems` keeps candidate
   lists bounded. The adapter's `additionalProperties: false` closure is
   mirrored so the request shape is otherwise unchanged.
2. Length caps remain app-side validation only. Callers already parse the
   terminal object with the same Zod schema, so the wire loses no enforcement
   that the app relies on.
3. A draft with a model-authored field exactly at its cap is treated as a
   silently cut answer: `finalizeTopicBatch` drops it exactly like a duplicate
   prompt, and the saved-batch loader filters at-cap candidates at read time so
   an already-persisted corrupt batch migrates without rewriting the file.
4. The topics prompt asks for briefs under about 150 words (roughly 900
   characters) for word-counted targets, and under about 400 characters for
   character-counted targets, both a soft margin below the 1200-character
   validation bound. The prompt also names the learner's practice target as the
   essay length, not the brief's length, so the two budgets cannot be confused.

## Consequences

- No request schema can make an endpoint truncate generation at a field cap;
  every surface goes through the one seam, so new shared schemas inherit the
  protection.
- The cap constants stay the validation bounds. A provider that cuts a string
  for a different reason is caught by the at-cap guard only when the cut lands
  exactly on a cap; a 1199-character cut still passes, as before.
- The endpoint needs no provider-specific quirk, and the app keeps one
  OpenAI-compatible adapter for every provider.
