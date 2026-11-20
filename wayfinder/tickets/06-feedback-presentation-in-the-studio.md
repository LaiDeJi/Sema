---
id: '06'
title: Feedback presentation in the studio
type: prototype
status: closed
claimed_by: 'ui session'
blocked_by: ['04']
created: 2026-11-19
---

## Question

The feedback contract: issues carry a document span, a free-form category, a
suggested fix, and an explanation in the user's L1. How do issues present in
the studio: inline marks (which mark, how dense), hover/click cards, the
inspector report (the seed is the prototype's 批改报告 panel), or a mix? How is
a suggested fix offered so the user copies it and the text is never
auto-applied? How does the user move between issues? How do results appear
while they stream in? How does the journal "seen N×" memory show without a new
model call?

Resolve with a throwaway HTML prototype extending the studio, linked from this
ticket, never merged. Builds on
[Feedback-on-writing UI patterns](04-feedback-ui-patterns.md); the call-state
policy from [LLM call states](03-llm-call-states.md) applies once settled.

## Resolution

Prototype: [sema-feedback-studio-prototype.html](../../prototype/sema-feedback-studio-prototype.html)
— eight working scenes in Paper (write, running, review, empty, short,
versions, new essay, blank draft): 获取反馈 runs a count-only stream and
settles once, marks ↔ cards sync, the queue walks with ‹ › and j / k, Copy
works, 全部标记 hides the hairline layer, versions switch the whole snapshot,
and the new-essay form creates a blank draft at its word target. Settled by
review of the prototype, 2026-11-20. Consumes the call-state policy of
[LLM call states](03-llm-call-states.md) and the patterns of
[Feedback-on-writing UI patterns](04-feedback-ui-patterns.md); it does not
reopen either.

**Review is a snapshot, read-only.** A settled run opens review mode on that
version's immutable snapshot: its text, its issues, its summary. The editor is
read-only here; 回到写作 returns to the live working draft with no marks, and
the next settle appends a new version (ticket 03). Marks never render on live
text, and nothing red appears while a run streams.

**Marks — two tiers, one red.** No category hues; `--feedback` stays the only
red on the writing surface. The **active issue** is the only saturated mark: a
1.5 px solid underline plus a `--feedback-soft` wash. Every other issue is a
1 px dotted underline in `--feedback-line`. Marks carry **no superscript
numbers** — numbers live in the cards, in document order. Hover shows a small
dark bubble with category + quote only; `explanationL1` never appears on hover
(too long, and keyboard/touch users would lose it). Click commits: the card
focuses and expands, and the mark scrolls into view; the caret never moves.
The inspector foot's **全部标记** toggle controls the hairline layer: on by
default (the scope of the report is visible), off hides every mark except the
active one for focused reading. No state ever turns all marks saturated; one
loud mark is the ceiling.

**The card.** Cards are ordered by span start. Collapsed, a card is: index
(`01`…), category as a small text label in `--text-3` (typography, never a
hue), the journal chip when present, then `~~quote~~ → suggestedFix` — the
struck quote in `--text-3`/`--feedback-line`, the fix in ink italic — and
**Copy as the only action**. Selecting a card expands exactly one explanation
(the active card's), below a dashed rule. There is no Accept, no bulk apply,
and no improved-text pane; the document is never rewritten by the app. Span
selection (选中原文) is deferred: review is read-only, and typing the fix
belongs to an edit-mode affordance that would need issue rebasing.

**Movement.** A document-order queue in the inspector foot: `‹ 3 / 12 ›` plus
`j` / `k`. Prev/next move the inspector and the active mark, never the caret;
card → mark and mark → card both scroll the counterpart into view. The end is
neutral: at `12 / 12` next disables, with no congratulation and no score.

**Filters are a view, not the queue.** Category chips (exact strings from the
current run, with counts; never canonicalised, never merged across runs)
narrow the card list only — the queue and counter stay document-wide.
Selecting an issue whose category is filtered out resets the filter to 全部.

**Journal memory, no model call.** A card may carry a quiet `见过 N 次` chip
read from the local journal (via IPC). v1 matching: same category **and** the
same normalized quote — whitespace collapsed, case- and punctuation-
insensitive — across the profile's journal, including earlier versions and
earlier documents. N counts occurrences including the current issue; the chip
appears when N ≥ 2. Fuzzy error-pattern clustering and per-category frequency
readouts belong to journal & stats (ticket 08), not here.

**Settle choreography.** Streaming is status only: the count slot, a 2 px
hairline, a locked editor, 取消 as the only exit (ticket 03). At settle the
report appears **once, complete**: marks and cards in one step, the first
issue made active (loud mark + expanded card) so the queue has an entry point —
but no focus is stolen and the page does not jump. The counter starts at
`1 / 12`. Filing happens at the same settle: the inspector foot states
`已自动记入错题本 · N 条`; there is no 存入错题本 action any more (ticket 03
commits once, together). An empty report is a success: 没有发现问题, `0 个问题`,
no marks, no green, no journal events, and the summary popover still carries
the level impression.

**Level impression.** Only inside 本轮小结: `summaryL1` plus `估算等级 X ·
仅供参考`. Never per card, never a badge in the docbar. No separate word-count
threshold is needed: feedback is already gated by the essay's own word target
(min 50), so every settled report qualifies — the gate is the threshold. The
estimate remains informative; it never touches the profile's level.

**Versions are self-contained.** In review the docbar carries a version
control (`v3 ▾`) listing `vN · word count · reviewedAt` with 当前. Selecting a
version swaps the whole snapshot — text, marks, cards, summary, level — so a
report never floats over text it was not computed on. Compare in v1 is
**switch and read**: pick an older draft, see its own report; no side-by-side
pane, no diff overlay (a second text surface competes with the user's text and
with the one-red layer). 回到写作 edits the working draft; the next settle
appends a new version. An empty result still becomes a version with 0 issues.

**New essay and the word target.** ＋新文档 opens the new-essay panel: 标题
(optional; empty becomes 无标题), 类型 自由写作 | 练习 (练习 shows the topic
block — candidate generation and reroll belong to ticket 10), and 字数目标:
建议 N · `<level band>` from ticket 03's per-framework table (CEFR A1–C2
60/80/100/150/200/250; HSK 1–6, 7–9 50/100/150/200/250/300/350; JLPT N5–N1
80/120/160/200/250; TOPIK 1–6 100/150/200/250/300/350), or 自定义 with a
stepper, 50–2000, unit 词 for Latin-script targets and 字 for CJK. 开始写作
opens a blank draft at that target. Below the target there is no request: the
inspector shows `先写满 N 个词再获取反馈。还差 M 个。` and 获取反馈 is disabled —
blocked, not failed. The target is per essay, stored with the document; it
never changes the profile level.

**Accessibility.** Marks are focusable buttons whose accessible name carries
index, category and quote; cards are focusable; filter chips and 全部标记
expose `aria-pressed`; one polite live-region announcement per settle,
selection, version switch and copy; `j` / `k` act only when focus is outside
fields; Esc closes the summary popover, the version menu and the new-essay
panel. Hover is never the only route to anything, and every state is text,
never colour alone. Review mode reads and copies; it never edits.

**Tokens.** Paper unchanged; no new colours. `--feedback` remains the only red
in the writing surface, and the report chrome reuses `--surface-panel`,
`--surface-card`, `--line`, `--text-*`.

**Not decided here.** Journal browsing and stats (08); drill material and
reuse (09); topic candidates and reroll (10); settings, logs and connection
editing (11); confidence/severity gating stays UI-level only until the shared
contract gains a field (04).
