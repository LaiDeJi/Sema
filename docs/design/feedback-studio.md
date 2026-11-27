# Feedback studio and report

Source: [#7](https://github.com/LaiDeJi/Sema/issues/7), consuming the patterns
of [#5](https://github.com/LaiDeJi/Sema/issues/5) and the call policy of
[#4](https://github.com/LaiDeJi/Sema/issues/4). Cross-references: #9 (journal
memory and level impressions), #10 (drill reuse), #11 (topic handoff and the
new-document panel).

## Scope

The studio is the writing and review surface. A user writes a live TipTap draft;
`获取反馈` runs feedback; a settled run opens a read-only review of that
version's immutable snapshot. The studio renders marks, cards, the ordered
queue, the summary/level popover, the version control, and saved per-issue
follow-up threads. It never accepts or applies a model rewrite. New-document
creation is specified in [new-document-panel.md](new-document-panel.md).

## Write mode

The live working draft is the only thing regular editing touches (#4). The
docbar carries document identity and studio actions. A fixed footer below the
scrolling prose carries only the live count (and the practice minimum on
practice documents), so both stay visible while writing (#2, #4, #7). Model and
reasoning-effort configuration are one app-wide default owned by Settings ›
模型与连接, never by a document or the footer. `获取反馈` is enabled only
when the draft meets that minimum; below it the inspector shows
`先写满 N 个词再获取反馈。还差 M 个。` and the action is disabled — blocked, not
failed (#4, #7). No marks render on live text (#7).

## Review is a snapshot, read-only

A settled run opens review mode on that version's immutable snapshot: its text,
its issues, its summary. The editor is read-only here. `回到写作` swaps only the
left pane back to the live working draft with no marks; the inspector keeps the
same report, selected version, active issue, category filter, and mark
preference. `查看反馈` / View feedback reopens that marked snapshot with no
model call, while `重新批改` is the explicit new paid review. A document with
saved versions therefore reopens its latest report after navigation or restart
without re-reviewing. The next settle appends a new version (#4, #7). Marks
never render on live text, and nothing red appears while a run streams (#7).

The count-only writing footer is a sibling of the whole writing/report work
area, so it spans under both the editor and the inspector. It shares the rail
profile footer's `--chrome-footer` height (44px) and bottom position, making
their top borders one continuous rule. The rail foot carries only the profile;
the provider name/status line and its inline verify action are gone — the
connection is managed in Settings. Review mode hides the writing footer.

## Marks — two tiers, one red

- No category hues; `--feedback` stays the only red on the writing surface
  (#7).
- The **active issue** is the only saturated mark: a 1.5px solid underline plus
  a `--feedback-soft` wash. Every other issue is a 1px dotted underline in
  `--feedback-line` (#7).
- Marks carry one **zero-padded order number** (`01`…) as a raised superscript
  after the error text, matching the cards, on the issue's first visible
  fragment in document order. A quote spanning lines (or interrupted by an
  overlap) shows the number once. Numbers stay document-wide when category
  filters narrow the cards; with `显示全部标记` off, only the active issue keeps
  its number. The number is `aria-hidden` and `user-select: none`, so it never
  duplicates the mark's accessible name or copied prose (#7).
- Hover shows a small dark bubble with category + quote only. `explanationL1`
  never appears on hover — it is too long, and keyboard/touch users would lose
  it (#7).
- Click commits: the card takes selection focus and the mark scrolls into
  view; the caret never moves. Explanations are already inline in every card,
  so selection never hides another card's explanation (#7).
- The inspector foot's **`显示全部标记`** (`Show all highlights`) toggle
  controls the hairline layer: on by default (the scope of the report is
  visible), off hides every mark except the active one for focused reading. It
  changes only what is highlighted; it never changes journal state. No state
  ever turns all marks saturated; one loud mark is the ceiling (#7).

## The card

Cards are ordered by span start. A card shows index (`01`…), category
as a small text label in `--text-3` (typography, never a hue), the journal chip
when present, then `~~quote~~ → suggestedFix` — the struck quote in
`--text-3`/`--feedback-line`, the fix in ink at weight 600, never italic
— with **Copy** and **Ask** as the card actions. Every card then shows its own
`explanationL1` inline below a dashed rule; there is no collapsed/expanded
state, and selecting a card only changes which issue is active (#7, #9).

## Saved follow-up Q&A

`Ask` / `追问` opens the saved conversation and composer below that issue's
original explanation; the thread is not always visible. `Hide` / `收起` inside
the opened thread collapses it again. Each question and answer is persisted on
the reviewed version, so threads survive navigation, restart, and an unchanged
re-review that preserves the version and issue ids; a changed draft leaves old
threads on their original version.

The answer is explanatory L1 prose. It is grounded in the immutable reviewed
text, the exact quote, suggested fix, original explanation, the profile's
L1/target language, and the earlier thread. The app never auto-applies a rewrite
and never silently edits the learner's text. One issue has at most one live
follow-up run; retry reuses the latest unanswered question and never duplicates
it. A failed or cancelled run keeps the saved question with `重试`; success
appends exactly one assistant message.

There is no Accept, no bulk apply, and no improved-text pane; the document is
never rewritten by the app (#7). Span selection (`选中原文`) is deferred: review
is read-only, and typing the fix belongs to an edit-mode affordance that would
need issue rebasing (#7).

The #5 pattern report supplies the same card shape: category + quote + fix
with `explanationL1` inline, the diff inside the card, and Copy as the
only action. It explicitly does not transfer accept/bulk-accept, whole-text
improved panes, multi-hue underlines, hover-only cards, parallel correction
passes, or naturalness scores (#5).

## Movement

A document-order queue in the inspector foot: `‹ 3 / 12 ›` plus `j` / `k`.
Prev/next move the inspector and the active mark, never the caret; card → mark
and mark → card both scroll the counterpart into view. The end is neutral: at
`12 / 12` next disables, with no congratulation and no score (#7).

## Filters are a view, not the queue

Category chips use the exact strings from the current run, with counts; they
are never canonicalised and never merged across runs. A chip narrows the card
list only — the queue and counter stay document-wide. Selecting an issue whose
category is filtered out resets the filter to `全部` (#7).

## Confidence and severity

Confidence/severity has no contract field. Any gating stays UI-level only unless
the shared schema changes; this is the recorded stance, not a v1 gap (#5, #7).

## Journal memory, no model call

A card may carry a quiet `见过 N 次` chip read from the local journal via IPC.
v1 matching is the same category **and** the same normalized quote — whitespace
collapsed, case- and punctuation-insensitive — across the profile's journal,
including earlier versions and earlier documents. N counts occurrences
including the current issue; the chip appears when N ≥ 2. Fuzzy error-pattern
clustering and per-category frequency readouts belong to journal & stats (#7,
#9), not here.

## Settle choreography

Streaming is status only: the count slot, a 2px hairline, a locked editor, and
`取消` as the only exit (#4). At settle the report appears **once, complete**:
marks and cards in one step, the first issue made active (loud mark + selected
card; every explanation already visible) so the queue has an entry point — but
no focus is stolen and the page does not jump. The counter starts at `1 / 12`
(#7).

Filing happens at the same settle: the inspector foot states
`已自动记入错题本 · N 条`; there is no `存入错题本` action any more — #4 commits
once, together (#4, #7). An empty report is a success: `没有发现问题`,
`0 个问题`, no marks, no green, no `issue` events, and the summary popover still
carries the level impression. The settled review still files one `level` event;
an unchanged re-run does the same (#4, #7, #9).

## Level impression

Only inside `本轮小结`: `summaryL1` plus `估算等级 X · 仅供参考`. Never per card,
never a badge in the docbar. No separate word-count threshold is needed:
feedback is already gated by the essay's own practice minimum (min 20), so
every settled report qualifies — the gate is the threshold. The estimate remains
informative; it never touches the profile's level (#7). The framework-qualified
form, recording, and suggestion thresholds are in
[journal-stats.md](journal-stats.md) (#9).

## Versions are self-contained

In review the docbar carries a version control (`v3 ▾`) listing
`vN · word count · reviewedAt` with `当前`. Selecting a version swaps the whole
snapshot — text, marks, cards, summary, level — so a report never floats over
text it was not computed on. Compare in v1 is **switch and read**: pick an older
draft, see its own report; no side-by-side pane, no diff overlay (a second text
surface competes with the user's text and with the one-red layer) (#7).

`回到写作` edits the working draft; the next settle appends a new version for
changed text and replaces the report for unchanged text. An empty result still
becomes a version with 0 issues (#4, #7). The stored version is the flat
snapshot addressed by `documentVersionId` (#4, #9). Versions are never
individually deleted; they live and die with their document (#9). An optional
per-issue `discussions` map on the version holds the saved Q&A threads; older
documents without it stay readable.

The replaced report is canonical. A surviving issue id keeps its id when only
the suggested fix or explanation changed; main appends an `issue_revision`
event, so the card, the 错题本 row/detail, and the next drill candidate read the
same correction. New ids file one `issue` event and removed ids append an
`issue_retraction`; the old events stay in the ledger as history and are never
edited or deleted (#4, #9). An identical re-review changes nothing in the
journal beyond its one `level` event.

## New essay

`＋新文档` opens the new-document panel: title, type (`自由写作 | 练习`), and
the practice minimum. It is specified in
[new-document-panel.md](new-document-panel.md) (#7, #11).

## Accessibility

Marks are focusable buttons whose accessible name carries index, category, and
quote; cards are focusable; every explanation stays in the reading order, so
the card carries no disclosure ARIA (`aria-expanded` / `aria-controls`) for it
— only the on-demand Ask thread keeps its own expanded state. Filter chips and
`显示全部标记` expose `aria-pressed`; one polite live-region announcement per
settle, selection, version switch, and copy; `j` / `k` act only when focus is
outside fields; Esc closes the summary popover, the version menu, and the
new-document panel. Hover is never the only route to anything, and every state
is text, never colour alone. Review mode reads and copies; it never edits (#7).

## Tokens

Paper unchanged; no new colours. `--feedback` remains the error-marking
family's red in the writing surface, and the report chrome reuses
`--surface-panel`, `--surface-card`, `--line`, and `--text-*` (#4, #7, #9).
The suggested fix never uses italics in any script; weight 600 and ink alone
(#7, #8, #9).

## Data and IPC implications

- A version is self-contained. `versions[]` stores id, documentId,
  reviewedAt, text, issues, summaryL1, estimatedLevel, wordCount, `model` (the
  app-wide modelId at review time), optional `effort` (the app-wide reasoning
  effort at review time, carried verbatim when the provider defines an id),
  `elapsedMs`, and an optional `discussions` map
  (issueId → `{ messages: [{ id, role, text, createdAt }] }`), addressed by
  `documentVersionId` (#4, #9, #12).
- Follow-up Q&A uses typed IPC. The renderer sends profile/document/version/issue
  ids and, for a new ask, the question; main validates ownership, appends the
  question atomically before the request, builds the prompt, and appends the
  assistant answer only after a complete `{ answerL1 }` response. Omit the
  question to retry the latest unanswered one. Cancellation, timeout, failure
  kinds, verification, redacted logging, and one-run-per-issue follow
  [llm-call-states.md](llm-call-states.md). The renderer never calls a model or
  reads a file.
- Issues use the shared `IssueSchema` (`id`, `quote`, `start`, `end`,
  free-form `category`, `suggestedFix`, `explanationL1`) (#3, #4, #7).
  `estimatedLevel` becomes framework-scoped post-map (#3, #9).
- The `见过 N 次` read is a typed IPC query over the journal; the renderer never
  reads files or aggregates (#7, #9). The exact channel is not named in #7;
  #9's `journal:list` / journal IPC set is the natural home.
- Filing at settle appends journal `issue` events once and stores the version
  together; no renderer file I/O (#4, #7).
- Document metadata includes `kind: free | practice`, `scenarioId`,
  `targetWords`, timestamps; practice documents add `unit` and topic metadata.
  Model and effort are not document state. Every run reads the current app-wide
  connection model and its `providerOptions.reasoningEffort` at start, so a draft
  saved before a Settings change still uses the new values. Legacy `meta.modelId`
  and `meta.effort` keys are ignored on read and removed by the next atomic save;
  prose and historical versions are never rewritten (#4, #7, #11).

## Copy

Settled Chinese strings include: `显示全部标记`, `见过 N 次`, `本轮小结`,
`估算等级 X · 仅供参考`, `已自动记入错题本 · N 条`, `没有发现问题`, `0 个问题`,
`回到写作`, `查看反馈`, `重新批改`, `＋新文档`, `追问`, `收起`, `发送` (the
answer itself is L1 model content), and `选中原文` (deferred). The English
wording is written during implementation; `en` is the fallback language. #4
supplies the shared call-state labels. The `~~quote~~ → suggestedFix` diff is
rendered inside the card; the struck quote and fix are text, not a new control
(#7). Follow-up UI chrome ships in `en` and `zh-CN`; answers are written in the
profile's L1.

## Not decided here

From #7, deferred and now specified elsewhere: journal browsing and stats (#9),
drill material and reuse (#10), topic candidates and reroll (#11), and settings,
logs, and connection editing (#12). This file does not reopen them.

Still unspecified or deferred on this surface:

- span selection / edit-mode issue rebasing (`选中原文`) (#7);
- document title renaming after creation; #11 leaves generated-title renaming
  to the studio, but #7 does not specify it;
- the exact channel for the `见过 N 次` query and whether it joins `journal:list`
  or is a dedicated read.

## Coherence notes

- **Resolved at assembly:** an empty or unchanged settled review files one
  `level` event and no `issue` events (#4, #7, #9).
- **Settled after assembly:** the fix is weight 600 + ink, no italics; versions
  are never individually deleted and carry `model`, optional `effort`, and
  `elapsedMs` from the run's app-wide configuration; confidence
  and severity remain UI-level only (#7, #8, #9).
- **Resolved at assembly:** versions use the flat `documentVersionId` model;
  there is no `vid`/`ranAt`/nested `report` (#4, #9).
- **Resolved at assembly:** the suggested fix has no italics in any script;
  weight and ink alone (#7, #9, #10), now fixed at weight 600 (#8).
- **Additive:** #2's docbar "only document identity and studio actions" is the
  baseline; #7's version control and #4's read-only pill are studio-state
  additions, not a reopening of #2's role for the bar.
