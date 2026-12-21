# Prompt contract

Source: the feedback-studio regressions of 2026-11-29 and ADR-0003. Applies to
every model feature in Sema, not only review and improvement.

## Shape

One prompt is exactly three layers:

1. **Base** — Sema's purpose, the learner's first language, target language,
   written variety, goal level, and scenarios, then the shared language,
   fidelity, placeholder, and source-data rules. It also states that every
   rewrite is a copyable suggestion and that the app never applies it.
2. **Feature** — the task, positive requirements, output shape, and limits for
   feedback, revision, improvement, follow-up Q&A, drill generation, drill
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
`FEEDBACK_SUMMARY_MAX_CHARS`, `IMPROVEMENT_NOTE_MAX_CHARS`, and
`IMPROVEMENT_TEXT_MAX_CHARS`. Schema field descriptions restate the output
contract where the model sees it.

## Feature modules

`packages/shared/src/prompts/` holds one module per feature plus the shared
`contract.ts` and `naming.ts`. The package stays portable: no Node or Electron
APIs. Main builds the prompt at run start and is the only layer that calls a
provider.

## Revision and improvement

The revision feature adds the accounting rules: every prior issue is resolved,
re-quoted with its prior id, or inferred resolved when its exact quote no longer
occurs. A no-error result returns an empty `issues` array and lists every prior
id. The improvement feature requires a complete text, not a summary or excerpt.
On free writing it preserves the draft's length, meaning, facts, details,
stance, and voice, and adds no new material. When a practice document carries a
topic assignment, the assignment defines the essay requirements: the model
satisfies every explicit content, reasoning, structure, length, and tone
requirement, adds missing required content, and checks the result against every
requirement before returning, while preserving existing facts and stance and
inventing no personal or real-world material. Both paths use clear natural
paragraph structure and may combine or split paragraphs. Teaching notes have no
fixed count: the model includes distinct high-value points in the order their
discussed changes appear in the improved essay, and may return none; main also
sorts the notes deterministically at settle and the pane applies that essay order
when reading older versions. The shared improvement validator enforces the completeness
contract before commit and settle; see [feedback-studio.md](feedback-studio.md).

## Re-run guidance

An improvement re-run may carry an optional learner reason, in any language and
capped at 200 characters. It is rendered as a fenced request block and paired
with one requirement: honor the guidance unless it conflicts with the
requirements above; the requirements above always win. The guidance can steer
tone, emphasis, and shape, but cannot authorize new facts, a different stance, or
a different target language. It is never language-checked and never enters the
call log. See ADR-0005.

## Model text and attempt note (2026-12-21)

The model-text feature writes one complete model text at the goal level fulfilling a topic
assignment, with no learner draft in the prompt: the topic title/prompt are
fenced task data, the output is `{ modelText, notesL1 }`, and optional
generation guidance follows the re-run rule above (fenced, 200 chars,
requirements win). Teaching notes quote the model text exactly and are
ordered by occurrence; main re-orders deterministically at settle. The
shared `assessModelText` guard rejects empty/placeholder text, length far
from the topic target, and at-cap strings, and withholds notes quoting
absent text (`notesWithheld`), mirroring the improvement guard without a
source draft.

The typing practice's opt-in note is a separate prompt: topic, model text,
and attempt in separate fenced blocks, one short L1 note out. Its schema has
no field for a rewrite, a verdict, or a score. See
[model-text.md](model-text.md).

## Own-version judgement

`自己写一遍` has one optional judgement prompt. It places the original draft, the
goal-level exemplar, and the learner's attempt in separate fenced blocks, names
the exemplar as a reference rather than required wording, and keeps meaning
ahead of wording. The strict output is one verdict (`atGoal`, `closeToGoal`,
`notYetAtGoal`) and one short L1 note. The requirements forbid rewriting the
learner's text, returning a replacement, or listing corrections; the schema has
no field for one. See ADR-0005.
