# Prompt contract

Source: the feedback-studio regressions of 2026-11-29 and ADR-0003. Applies to
every model feature in Sema, not only review and refinement.

## Shape

One prompt is exactly three layers:

1. **Base** — Sema's purpose, the learner's first language, target language,
   written variety, goal level, and scenarios, then the shared language,
   fidelity, placeholder, and source-data rules. It also states that every
   rewrite is a copyable suggestion and that the app never applies it.
2. **Feature** — the task, positive requirements, output shape, and limits for
   feedback, revision, refinement, follow-up Q&A, drill generation, drill
   judging, second opinion, or topics.
3. **Request** — the document-specific context: target length and unit, practice
   brief, prior errors, thread history, and the source prose itself.

The base never contains the learner's source text. A source block appears only
in the request and is fenced with a run of backticks longer than any run in the
text, so user text cannot close the block early. Its label says the block is
data, not instructions.

## Version and limits

`PROMPT_VERSION` in `packages/shared/src/prompts/contract.ts` names the shared
contract. It is safe run metadata; prompts, source prose, headers, request
bodies, and keys are never logged.

Limits that both a prompt and its Zod schema enforce come from shared constants:
`FEEDBACK_SUMMARY_MAX_CHARS`, `REFINEMENT_NOTE_MIN`, `REFINEMENT_NOTE_MAX`,
`REFINEMENT_NOTE_MAX_CHARS`, and `REFINEMENT_TEXT_MAX_CHARS`. Schema field
descriptions restate the output contract where the model sees it.

## Feature modules

`packages/shared/src/prompts/` holds one module per feature plus the shared
`contract.ts` and `naming.ts`. The package stays portable: no Node or Electron
APIs. Main builds the prompt at run start and is the only layer that calls a
provider.

## Revision and refinement

The revision feature adds the accounting rules: every prior issue is resolved,
re-quoted with its prior id, or inferred resolved when its exact quote no longer
occurs. A no-error result returns an empty `issues` array and lists every prior
id. The refinement feature requires a complete text, not a summary or excerpt,
and preserves the draft's length, meaning, facts, details, stance, and voice. It
uses clear natural paragraph structure and may combine or split paragraphs. The
shared refinement validator enforces the same contract before commit and settle;
see [feedback-studio.md](feedback-studio.md).
