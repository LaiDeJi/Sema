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
queue, the summary/level popover, and the version control. It never accepts or
applies a model rewrite. New-document creation is specified in
[new-document-panel.md](new-document-panel.md).

## Write mode

The live working draft is the only thing regular editing touches (#4). The
docbar carries document identity and studio actions; the word count and the
essay's target are visible (#2, #4, #7). `获取反馈` is enabled only when the
draft meets its word target; below it the inspector shows
`先写满 N 个词再获取反馈。还差 M 个。` and the action is disabled — blocked, not
failed (#4, #7). No marks render on live text (#7).

## Review is a snapshot, read-only

A settled run opens review mode on that version's immutable snapshot: its text,
its issues, its summary. The editor is read-only here. `回到写作` returns to the
live working draft with no marks, and the next settle appends a new version
(#4, #7). Marks never render on live text, and nothing red appears while a run
streams (#7).

## Marks — two tiers, one red

- No category hues; `--feedback` stays the only red on the writing surface
  (#7).
- The **active issue** is the only saturated mark: a 1.5px solid underline plus
  a `--feedback-soft` wash. Every other issue is a 1px dotted underline in
  `--feedback-line` (#7).
- Marks carry **no superscript numbers**; numbers live in the cards, in
  document order (#7).
- Hover shows a small dark bubble with category + quote only. `explanationL1`
  never appears on hover — it is too long, and keyboard/touch users would lose
  it (#7).
- Click commits: the card focuses and expands, and the mark scrolls into view;
  the caret never moves (#7).
- The inspector foot's **`全部标记`** toggle controls the hairline layer: on by
  default (the scope of the report is visible), off hides every mark except the
  active one for focused reading. No state ever turns all marks saturated; one
  loud mark is the ceiling (#7).

## The card

Cards are ordered by span start. Collapsed, a card is: index (`01`…), category
as a small text label in `--text-3` (typography, never a hue), the journal chip
when present, then `~~quote~~ → suggestedFix` — the struck quote in
`--text-3`/`--feedback-line`, the fix in ink italic — and **Copy as the only
action**. Selecting a card expands exactly one explanation (the active card's),
below a dashed rule (#7).

There is no Accept, no bulk apply, and no improved-text pane; the document is
never rewritten by the app (#7). Span selection (`选中原文`) is deferred: review
is read-only, and typing the fix belongs to an edit-mode affordance that would
need issue rebasing (#7).

The #5 pattern report supplies the same card shape: category + quote + fix
collapsed, `explanationL1` expanded, the diff inside the card, and Copy as the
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
marks and cards in one step, the first issue made active (loud mark + expanded
card) so the queue has an entry point — but no focus is stolen and the page does
not jump. The counter starts at `1 / 12` (#7).

Filing happens at the same settle: the inspector foot states
`已自动记入错题本 · N 条`; there is no `存入错题本` action any more — #4 commits
once, together (#4, #7). An empty report is a success: `没有发现问题`,
`0 个问题`, no marks, no green, no journal events, and the summary popover still
carries the level impression (#7). The "no journal events" clause conflicts with
#9's level event; see the coherence notes.

## Level impression

Only inside `本轮小结`: `summaryL1` plus `估算等级 X · 仅供参考`. Never per card,
never a badge in the docbar. No separate word-count threshold is needed:
feedback is already gated by the essay's own word target (min 50), so every
settled report qualifies — the gate is the threshold. The estimate remains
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

`回到写作` edits the working draft; the next settle appends a new version. An
empty result still becomes a version with 0 issues (#7). The stored version
shape and the version id name are unresolved between #4 and #9; see the
coherence notes.

## New essay

`＋新文档` opens the new-document panel: title, type (`自由写作 | 练习`), and
the word target. It is specified in
[new-document-panel.md](new-document-panel.md) (#7, #11).

## Accessibility

Marks are focusable buttons whose accessible name carries index, category, and
quote; cards are focusable; filter chips and `全部标记` expose `aria-pressed`;
one polite live-region announcement per settle, selection, version switch, and
copy; `j` / `k` act only when focus is outside fields; Esc closes the summary
popover, the version menu, and the new-document panel. Hover is never the only
route to anything, and every state is text, never colour alone. Review mode
reads and copies; it never edits (#7).

## Tokens

Paper unchanged; no new colours. `--feedback` remains the only red in the
writing surface, and the report chrome reuses `--surface-panel`,
`--surface-card`, `--line`, and `--text-*` (#7). CJK is never faux-italicised
(#9, #10); #7's "fix in ink italic" conflicts with that for CJK fixes — see the
coherence notes.

## Data and IPC implications

- A version is self-contained. #4 stores `versions[]` as
  `{ vid, snapshot, textHash, wordCount, ranAt, report: { issues, summaryL1,
estimatedLevel, model, elapsedMs } }`; #9 describes a flat
  `{ id, documentId, reviewedAt, text, issues, summaryL1, estimatedLevel,
wordCount }` addressed by `documentVersionId`. The conflict is recorded, not
  resolved.
- Issues use the shared `IssueSchema` (`id`, `quote`, `start`, `end`,
  free-form `category`, `suggestedFix`, `explanationL1`) (#3, #4, #7).
  `estimatedLevel` becomes framework-scoped post-map (#3, #9).
- The `见过 N 次` read is a typed IPC query over the journal; the renderer never
  reads files or aggregates (#7, #9). The exact channel is not named in #7;
  #9's `journal:list` / journal IPC set is the natural home.
- Filing at settle appends journal `issue` events once and stores the version
  together; no renderer file I/O (#4, #7).
- Document metadata includes `kind: free | practice`, scenario, word target,
  timestamps; practice documents add topic metadata (#4, #7, #11).

## Copy

Settled Chinese strings include: `全部标记`, `见过 N 次`, `本轮小结`,
`估算等级 X · 仅供参考`, `已自动记入错题本 · N 条`, `没有发现问题`, `0 个问题`,
`回到写作`, `重新批改`, `＋新文档`, `选中原文` (deferred). The English wording is
not quoted in #7; #4 supplies the shared call-state labels. The
`~~quote~~ → suggestedFix` diff is rendered inside the card; the struck quote
and fix are text, not a new control (#7).

## Not decided here

From #7, deferred and now specified elsewhere: journal browsing and stats (#9),
drill material and reuse (#10), topic candidates and reroll (#11), and settings,
logs, and connection editing (#12). This file does not reopen them.

Still unspecified or deferred on this surface:

- confidence/severity gating; there is no contract field, and any gating stays
  UI-level only unless the shared schema changes (#5, #7);
- span selection / edit-mode issue rebasing (`选中原文`) (#7);
- document title renaming after creation; #11 leaves generated-title renaming
  to the studio, but #7 does not specify it;
- the CJK/non-italic treatment of the suggested fix (see the conflict);
- the English copy for the studio chrome and card labels;
- whether a version can be deleted (no deletion is specified; versions are
  self-contained snapshots);
- the exact channel for the `见过 N 次` query and whether it joins `journal:list`
  or is a dedicated read.

## Coherence notes

- **Open conflict:** a zero-issue report. #7 (and #4) says "no journal events";
  #9 says every settled review records one `level` event. Reopen #4 (with #7's
  sentence) or #9.
- **Open conflict:** the version record shape and `vid`/`ranAt`/`report` vs
  `id`/`reviewedAt`/flat fields, and `versionId` vs `documentVersionId`.
  Reopen #4 (schema owner) to reconcile with #9.
- **Open conflict:** #7's fix in ink italic vs #9/#10's "CJK is not
  faux-italicised". Reopen #7 to define the CJK/non-italic fix treatment.
- **Wording:** #7 calls `--feedback` "the only red"; #4 also uses it for
  failures and #10 for the drill target span and partial/off pips. The rule is
  one red hue, no category hues; see [README.md](README.md#open-cross-check-items).
- **Additive:** #2's docbar "only document identity and studio actions" is the
  baseline; #7's version control and #4's read-only pill are studio-state
  additions, not a reopening of #2's role for the bar.
