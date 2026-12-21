# 0010 — Wire schemas are strict-complete: every property required, optionals nullable

- Status: accepted
- Date: 2026-12-21

## Context

`wireSchemaOf` (`packages/app/src/main/llm/wire-schema.ts`, ADR 0006) strips
string `maxLength` and mirrors the adapter's `additionalProperties: false`
closure, but it preserved Zod's `required` list unchanged: optional and
defaulted fields stayed out of `required`. Strict structured-output providers
reject that shape. muse-ember-1.1 via opencode Go answers HTTP 400 with
`'required' is required to be supplied and to be an array including every key
in properties. Missing 'resolvedIssueIds'.` (revision) and the same error for
`scenarioId` (topics). Full review and improvement succeeded only because all
their fields happen to be required.

## Decision

1. **Every object node on the wire is strict-complete.** `wireSchemaOf` sets
   `required` to every key in the node's `properties` map, in declaration
   order, recursively — including objects nested under `items` and union
   branches. Only schema positions are rewritten; data-valued keywords
   (`default`, `examples`, `const`, `enum`) keep their value verbatim, so a
   default that merely looks like an object schema gains no `required`.
2. **Optional semantics survive as null, app-side.** The shared output schemas
   make their optional fields nullable rather than forcing the model to
   fabricate a value: `RevisionModelIssueSchema.priorIssueId` and
   `SecondOpinionOutputSchema.reasonL1` are `.nullish()` (joining the already
   nullish `TopicGenerationDraftSchema.scenarioId`). Consumers treat null as
   absent: the revision check accepts a prior id only when it is `!= null`,
   `secondOpinionVerdict` already maps a missing reason to none, and topic
   finalization already reads a null scenario id as no scenario.
   `resolvedIssueIds` stays a plain array with its app-side `.default([])`;
   the wire requires the key, so the model returns `[]` when nothing resolved.
3. **New optional model fields must be nullable.** A future `.optional()` (or
   input-side default) in a streaming schema would land in `required` without
   admitting null, forcing the model to invent a value on strict endpoints.
   Use `.nullish()` for genuinely absent-able fields. A provider test asserts
   every object in every streaming schema lists all its properties.

## Consequences

- Strict endpoints accept every Sema request; non-strict endpoints are
  unaffected because `.nullish()` still accepts an omitted key on parse, and
  the app re-validates the terminal object with the same Zod schema.
- The model emits every key on every reply — `null` or `[]` where a field does
  not apply — a negligible token cost for losing the HTTP 400 class entirely.
- The strict-completeness rule lives in the one `wireSchemaOf` seam (ADR 0006),
  so new shared schemas inherit it; there is no per-provider quirk.
