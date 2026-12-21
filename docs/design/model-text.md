# Model text

Source: product decision in the 2026-12-21 model-text thread. Cross-references:
[topics.md](topics.md) (candidates, handoff, freshness), [feedback-studio.md](feedback-studio.md)
(the other three workspaces, 自己写一遍), [prompts.md](prompts.md),
[llm-call-states.md](llm-call-states.md), [new-document-panel.md](new-document-panel.md),
[ADR-0011](../adr/0011-model-text-fourth-studio-tab.md).

## Scope

The studio's fourth workspace tab, `范文` / Model text: one complete
model text answering a topic assignment, read in the studio, with typing
practice against it. It is not a reading surface under Topics, not a fifth
review mode, and never a document version. The model follows the topic, not
the learner's draft; no draft is an input to its generation.

## Entry points

- **Topics rows.** Every generated candidate carries a `范文` / Model text
  action beside `用这篇` / `继续写`. With a started practice document it opens
  that document on the Model text tab. Without one it opens the studio
  draft-less on the Model text tab with the candidate snapshot — no document
  is created — and the tab offers `用这篇`, which opens the existing
  new-document panel prefilled with that topic; creating lands in Writing.
- **The workspace switch.** The fourth tab always selects the Model text
  workspace. A document's `meta.topic` supplies the topic; a draft-less
  handoff supplies it until a document is created, a profile switch drops
  it, or another handoff replaces it.
- **Free writing.** A document without `meta.topic` shows the empty panel:
  a model text needs a topic, with a route to Topics (generated topics and
  自拟题目）. There is no typed-topic form inside the studio.

## The model text

Generation is explicit only; opening the tab never calls a model. The prompt
([prompts.md](prompts.md)) fences the topic assignment as task data and asks
for a complete text in the form the assignment asks for (essay, email, …) at
the profile's goal level, in the target language and written variety, aimed
at the topic's practice target. The result is the complete model text plus a
few high-value teaching notes in L1: each explains one choice that makes the
text work at the goal level, notes are ordered by where their discussed choice occurs in
the model, and quoted model text is copied exactly. There is no issues list,
no rewrite tied to a draft, and no score.

`Generate another` reveals the same optional guidance strip as the
improvement re-run (≤200 characters, any language, requirements win) and
replaces the stored model one-way after settle; `取消` during the run keeps
the old model. The settled record stores the guidance it ran with.

Copy is the only action on the text and notes. Nothing is inserted into the
draft, and no journal event, stat, or drill record is written.

## Typing practice

Beside Copy, `自己写一遍` / Type it out yourself opens the practice block,
collapsed by default like the improvement activity:

- **Read** is the default stage: the model sits open, read-only.
- **Practise** hides the model; the learner types the text from memory in a
  paragraph scratch editor. `偷看` / Peek pins the model open as a second
  column while typing continues; peeking is never recorded or scored.
- **Check** (`对照`) runs a deterministic local comparison — no model call —
  showing the typed version against the model side by side with the
  improvement green/grey grammar.
- After the comparison the learner may opt in to one short L1 note (`要一条简短提示`):
  a separate prompt returns exactly one note — no rewrite, no issues list,
  no verdict scale.

The attempt and note are renderer session state keyed by
`(profileId, topicKey)`: navigation restores them, restart discards them.
They never enter a document, the journal, the model file, or a prose log.
There is no write-your-own-essay judging in v1.

## Persistence

One durable model per `(profileId, topic.key)` at
`profiles/<id>/topics/model-texts/<sha256(topicKey)>.json`, one atomic
temp-file + rename write per settle. The record is
`{ topicKey, topic (snapshot), text, notesL1, notesWithheld?, goalLevel,
guidance?, model, effort?, generatedAt, promptVersion, basis }`; the basis
(l1, target, variety, unit, target) is provenance only. Settings changes
never mark a model outdated or clear it. Missing, corrupt, or unrecognized
files read as no model (unknown fields are stripped, ADR-0006 cap-at-length
rows are filtered), and the tab offers generation again.

Topic keys: a generated candidate's stable `key`; an own topic's `own-<uuid>`
assigned by main at creation and fixed thereafter.

## Runs

An app-lifetime run in the shared frame ([llm-call-states.md](llm-call-states.md)):
one live run per `(profileId, topicKey)`, immutable snapshot (topic, target,
guidance, profile languages/level, connection at start), status only while
streaming, settle once, atomic store only on settle, explicit run-id Cancel
or app quit as the only stops. While a model run (or a feedback run) is live
the workspace switch is locked and the running pane's Cancel is the only
surface action. A settle completed off-surface produces the one polite
completion notice; explicit cancellation is silent. Missing connection is
blocked, not failed; failures reuse the eight-kind copy with Retry /
Check connection. The call log records `surface: 'model-text'` with safe run
metadata only (plus `droppedNotes` counts), never prose. The attempt note
logs as `model-text` with `feature: 'model-attempt-note'`.

The completeness guard ([prompts.md](prompts.md)) screens the output before
the store: placeholder or empty text, a length far below or beyond the topic
target, or a string exactly at its cap is fatal and writes nothing; a note
quoting text absent from the model is withheld alone and counted in
`notesWithheld`, with the same quiet line the improvement pane shows.

## Own topic (自拟题目)

Topics carries `自拟题目` / Start with my own topic beside Regenerate. It
opens the existing new-document panel in own-topic mode: title (optional),
prompt (required, ≤1200 chars), practice minimum prefilled from the profile
goal level's recommendation and editable. `开始写作` creates one practice
document carrying the custom topic (`meta.topic`, empty why-line, `own-…`
key) and lands in Writing, where the Model text tab works as for a generated
topic. The manual `练习` path without a topic stays blocked; a custom topic
counts as a topic because, by creation, it is one.

## Layout, tokens, language

The tab follows the improvement pane's chrome: a toolbar (title, goal level,
topic prompt line, Generate another / Copy / practice entry), one manuscript
column for the read view, and the collapsible teaching-notes strip below.
Practice stacks under 620px. Paper/Night tokens only; the one green pair
marks the model side of the compare and nothing else; no feedback red.
Chrome ships `en` + `zh-CN` with English fallback; notes and the practice
note stay in L1, the model and topic in the target language/variety.

## Data and IPC implications

- `modelText:get` returns the durable model for a topic snapshot's key or
  null; `modelText:start/cancel/state` own the generation run;
  `modelText:attemptNote*` owns the practice note. The renderer sends ids,
  the topic snapshot, target, and optional guidance; main reads the profile
  and connection and builds the prompt.
- `documents:createFromOwnTopic` creates the own-topic practice document;
  `documents:openOrCreateFromTopic` is unchanged for generated candidates.
- The document `topic.whyL1` may be empty (own topics); generated blocks
  always carry one. Earlier documents parse unchanged.

## Not decided here

- Whether a stored model should ever be offered for regeneration prompts
  based on settings drift — settled no: provenance only, regenerate is
  manual (ADR-0011).
- A write-your-own-essay follow-up to typing practice; out of v1 scope here.
