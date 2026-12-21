# Feedback studio and report

Source: [#7](https://github.com/LaiDeJi/Sema/issues/7), consuming the patterns
of [#5](https://github.com/LaiDeJi/Sema/issues/5) and the call policy of
[#4](https://github.com/LaiDeJi/Sema/issues/4). Cross-references: #9 (journal
memory and level impressions), #10 (drill reuse), #11 (topic handoff and the
new-document panel).

## Scope

The studio is the writing and review surface. A user writes a live TipTap draft
and chooses one of two explicit modes (a fourth workspace tab, Model text,
joined in 2026-12-21 — see below):

- **检查错误 / Correctness** reports clear errors only and tracks a revision
  against the latest correctness report.
- **目标水平示范 / Goal-level improvement** produces one complete goal-level
  model text plus L1 teaching notes.

The two modes replace the earlier per-issue material/optional proposal. There is
no severity or material/optional field on an issue. New-document creation is
specified in [new-document-panel.md](new-document-panel.md).

The studio never accepts or applies a model rewrite. An improvement is a copyable
suggestion only.

## Prompt contract

Every studio model feature composes one versioned base prompt with its feature
task and a request context: feedback, revision, improvement, follow-up Q&A,
drills, second opinion, and topics. The base carries Sema's purpose, the
learner's L1/target/variety/level/scenarios, the language and fidelity rules,
the data-not-instructions rule, and the fact that rewrites are suggestions only.
Each feature adds its own positive requirements, sources, output shape, and
limits. The request context carries document-specific data such as target
length, unit, practice brief, prior errors, or thread history.

Source prose appears only in the request, inside a fence chosen to be longer
than any backtick run in that text. Prompts and source text are never logged;
the shared prompt version is safe metadata. Limits used by both prompt and schema
come from shared constants. See [prompts.md](prompts.md).

## Write mode

The live working draft is the only thing regular editing touches (#4). The
54px docbar carries document identity, the version control, the three-way
workspace switch (`写作 / 检查错误 / 目标水平示范`), and the `⋯` overflow menu
with New document; it does not carry a workspace action. Each visible workspace
renders its own action in the workspace itself: Writing puts `检查错误` and
`生成目标水平示范` in the fixed footer beside the count, correctness puts
`重新检查` in the report summary, and improvement puts `重新生成示范` beside
Copy. Write mode is **one focused manuscript column**; there is no empty
inspector. `写作` in the switch is the direct route back to the live editor; it
replaces the old overflow-menu row. More actions keeps truly secondary items:
New document, the narrow-width version selector, and the read-only notice. The
fixed footer below the scrolling prose carries the live count, the practice
guard when the minimum is not met, and Writing's two actions. Both actions stay
disabled until the minimum is met — blocked, not failed (#4, #7). The run
overlay's `取消` is the only cancel control while a run streams.

Model and reasoning-effort configuration remain one app-wide default owned by
Settings › 模型与连接. They are not document state.

### Workspace switch and empty review modes

The visible workspace is explicit state — `writing`, `correctness`, or
`improvement` — and is never inferred from whether a report snapshot happens to
be open. It also owns its primary action, which sits in the workspace itself:
the hidden or remembered review mode must never decide what another workspace's
button does. The mode tabs behave accordingly:

- Clicking a mode tab always selects that workspace. The tabs are disabled only
  while a run streams.
- A mode with a saved result opens its latest version.
- A mode with no saved result stays selected and shows a mode-specific empty
  panel: `还没有检查错误` or `还没有目标水平示范`, one sentence naming what that
  mode will show, and the explicit `检查错误` or `生成目标水平示范` action. A tab
  click never starts a model call; the practice minimum still blocks the action.
- `写作` returns to the live editor and remembers the selected review mode and
  report. Clicking that mode again reopens it, even when its snapshot was
  closed. A selected mode must therefore never read as Writing just because no
  snapshot is open.
- Writing always shows its two explicit actions in its footer — `检查错误` and
  `生成目标水平示范` — regardless of the last remembered mode. Correctness shows
  `重新检查` in the report summary; improvement shows `重新生成示范` in its pane.
- A document opens with the correctness task remembered; the newest saved
  version never seeds an action. A run rehydrated after navigation is a read of
  an already-settled state, not a fresh settle, so it never auto-opens a
  workspace.

## Mode 1 — correctness

### What counts

The model reports only clear errors:

- misspellings and typos;
- grammar mistakes;
- punctuation mistakes;
- word choices that change the meaning.

Optional style, tone, and wording preferences are **not** correctness issues.
The inspector states this scope permanently:
`只报告明确的错误。可选的措辞改进属于「目标水平示范」。` A sentence that is
already correct but could sound more natural is left for improvement.

Completion means there are no open correctness issues, not that the essay is
perfect. The copy says `0 个待修改` and
`这次检查没有发现需要修改的错误。`; it never claims the essay could not be
improved.

### Full check, reuse, and revision check

The run planner is deterministic:

1. Find the latest usable correctness report (legacy versions included).
2. **Text that matches a saved correctness report exactly** reuses that report
   and makes no model call. This includes a draft the user reverted to after a
   later version. The result settles immediately with `reused: true`; no
   document version and no journal event is written. Reuse runs before the
   connection check, so a saved report still opens when no endpoint is
   configured.
3. **Changed text with a prior correctness report** is a revision check against
   the latest one. The prompt carries every prior issue id, quote, category,
   and suggested fix, plus the prior text as context.
4. **No prior correctness report** is a full review.

The correctness action is `检查错误` on the first pass and `重新检查` when the
live text has changed since a saved correctness report. When the live text
exactly matches one, `重新检查` still starts the action: main reuses that saved
report with no model call and settles immediately. The report summary keeps the
same `重新检查` control while a report is open; there is no separate `查看结果`
or `查看反馈` action. The practice minimum can be below the minimum after an
edit, so the report's action is disabled with the blocked line rather than
hidden.

A revision check returns `resolvedIssueIds` plus the current `issues`. Every
prior issue is accounted for exactly once:

- resolved — listed in `resolvedIssueIds` when the new text fixes it;
- inferred resolved — the prior issue's exact quote no longer occurs anywhere
  in the new text, even when the model omitted its id;
- remaining — quoted again from the current text with `priorIssueId`;
- re-quoted — the model quotes the same words without `priorIssueId`; main
  preserves the prior id;
- new — quoted with no `priorIssueId`.

Main rejects an output that drops a prior issue whose quote still occurs,
invents an id, or lists an id twice. Inferring a resolution from a removed
quote keeps one forgotten id from invalidating a sound check, while the
remaining-quote rule still rejects a silently dropped open issue. The revision
prompt explicitly asks for a no-error output to return an empty `issues` array
and list every prior id in `resolvedIssueIds`.

A revision that resolves every prior issue and finds no new error settles as
`settled-empty`, not as an unaccounted failure. Its completion notice is
`上次检查的问题都已解决。这次检查没有发现新的错误。` /
`The issues from the last check are gone. This check found no new errors.`
A remaining issue keeps its prior id, so its report address and saved follow-up
thread stay stable. Resolved issues are stored on the new version as
`resolvedIssues` for the completion view; they are not retracted from the
append-only journal, which remains a record of mistakes the learner has made.

### Correctness layout

The left pane is the immutable reviewed text, marked with the one-red family. The
right pane is the issue inspector:

- header `检查错误`, with `N 个待修改` and the permanent scope note;
- a compact completion summary: the open count, the neutral completion sentence,
  and a `完整检查` / `修订检查` chip;
- a revision breakdown: resolved count, still-open prior count, and newly found
  count; remaining cards carry a quiet `上次未改完` chip, and a collapsible
  `已解决 N 条上次的问题` list keeps the prior quotes;
- category chips, cards, the document-order queue, saved follow-up Q&A, and the
  filing line described below.

There is no Accept and no bulk apply. Review reads and copies; it never edits
the draft.

## Mode 2 — goal-level improvement

### What it produces

One complete `improvedText` in the target language and a list of teaching notes in
the learner's L1, ordered by where each discussed change appears in the improved
essay. There is no fixed note count; the list may be empty when there is no
useful teaching point. Notes must name distinct, high-value teaching points and
explain concrete changes and why they matter; the model must not pad or repeat
them. The goal level is the **learner's selected profile level**, never the
model's estimated level.

The app keeps essay order deterministically rather than trusting model output
order alone: at settle, main sorts the stored notes by the earliest quoted
passage in `improvedText`, falling back to a draft-only passage scaled to its
approximate position; a note with no locatable quote keeps its relative order at
the end. The pane applies the same order when reading a version stored before
this rule, and Copy teaching notes copies that order. The sort is stable, so
equal anchors keep the model's order.

On a free-writing document, the prompt asks the model to preserve meaning, facts,
details, stance, and voice, and not to add new facts, opinions, examples, or a
different story. On a practice document with a topic assignment, that assignment
defines the essay requirements: the model must satisfy every explicit content,
reasoning, structure, length, and tone requirement, add missing required content
instead of merely polishing an incomplete draft, and choose and develop a clear
position when the draft has none. It may add required reasons, examples,
practical details, objections, rebuttals, and a conclusion, while preserving the
draft's existing facts and stance. It must not invent personal experiences,
biographical details, real-world events, or unrelated material. Before returning,
it compares the result against every assignment requirement. The topic assignment
travels in the request as fenced task data.

Both paths ask for clear, natural paragraph structure: the model may combine or
split paragraphs when that makes the essay read better, as long as no required
content is lost. On free writing that means every fact and idea stays; with a
topic assignment, the assignment's length requirement governs when it states
one.

Every improvement starts from the user's original visible draft, not from an
earlier improved output. The improved text is never written back to the document,
so another improvement cannot accidentally continue from the previous exemplar.

An improvement version stores the original `text` plus
`improvement: { text, notesL1, goalLevel, notesWithheld? }`. It carries
`issues: []` and no summary or level impression. It is not a correctness report.
`notesWithheld` is optional, so documents written before the field parse
unchanged and are never rewritten.

### Completeness guard

A complete model is not a summary or an excerpt. The same shared validator
screens the model output before commit and again before settle, so neither path
can store an incomplete result:

- a severe source/output unit collapse (for example 280 words to 38), counted
  with `countWritingUnits` so CJK characters use character counting;
- target-length sanity when the output explodes far beyond the draft;
- placeholder or degenerate `improvedText` / teaching-note fields;
- provider `finishReason: "length"`, even when the JSON parses, because the
  endpoint cut the answer off.

The first three and a truncated provider response are fatal: they question the
model text itself, so the run rejects with the same stable reason strings.
A substantial teaching-note quotation that appears in neither the draft nor the
returned model is different: only that note is withheld. The model text and
every good note are kept, and the version records the count in
`notesWithheld`. Typography never counts as different text: curly versus
straight quotes and apostrophes, dash variants, ellipses (`...` versus `…`),
and nested quotation marks are folded before matching. A long quote trimmed with an ellipsis is checked piece
by piece, so every remaining piece must still name real text. Dropping every
note is valid — the prompt already allows an empty `notesL1`.

The guard is not a silent repair pass: when notes are withheld, the pane shows
`有 N 条教学提示引用了原文中不存在的话，已隐藏。` /
`Withheld N teaching notes that quoted text that does not exist.` from the
version field. The calls log records the withheld count plus content-free
per-note evidence (script tag and an approximate similarity ratio), never the
note, quote, or draft.

The thresholds are deliberately conservative; they catch obvious collapse
without policing normal editing. Paragraph count is not a completeness rule: a
full-length model may flatten, combine, or split paragraphs when its arrangement
is more natural, because the learner is judged on the writing, not on preserving
the draft's paragraph arrangement. There is no automatic retry; the learner can
run the explicit action again.

Improvements saved before this guard stay in history without being rewritten.
The read side assesses them with the same rules: an existing short improvement is
labelled `示范不完整` / `Incomplete improvement`, its Copy actions are disabled,
and the pane offers `重新生成示范` / `Improve to goal level again`. A legacy
saved note that still invents a quote also keeps the incomplete label rather
than being presented as valid. The original text and teaching notes remain
readable.

### No journal, stats, or drill records

Mode 2 never appends a journal event. It creates no `issue` event, no
`level` event, no stats row, and no drill candidate. An improvement difference is
a wording suggestion, not a mistake. Unchanged-text reuse does not apply to
improvement: each explicit action writes a new immutable improvement version.

### Re-run reason

`重新生成示范` reveals a compact inline strip in the pane header instead of
starting immediately. The strip holds one optional line in any language, capped
at 200 characters and always showing a live `N / 200` readout, with confirm and
cancel. Confirm runs the improvement with the reason; cancel collapses the strip
without a call. The prompt honors the reason unless it conflicts with the
fidelity or topic requirements, which always win. The settled version stores the trimmed reason as an optional `improvement`
payload field and the pane shows `再改原因：“…”` / `Re-run reason: “…”` as one
quiet line under its header. Old versions without a reason parse unchanged; the
reason text never enters the call log, which continues to record metadata only.
See ADR-0005.

### 自己写一遍 (write your own version)

A complete saved improvement also offers `自己写一遍` beside the re-run action.
Entry costs no model call and is not gated by the practice minimum. In the
writing state the original and the exemplar are both hidden — the learner
writes from memory, so no plain or struck text can leak the answer — the
teaching notes stay open, and the column is a scratch surface. The attempt is
paragraph prose with the same paragraph spacing as the exemplar; Enter starts a
new paragraph. Blank lines are paragraph breaks, never empty paragraphs — the
same collapse the exemplar rendering applies — so leading, trailing, and
repeated blank lines serialize back as single paragraph joins. The attempt
editor is genuinely paragraph-only (document, paragraph, and text nodes plus
history; no marks or other blocks). It caps the attempt at 60,000 characters
counting each paragraph break as one character: typing or pasting past the cap
truncates to the remaining budget, like a textarea's `maxLength`, including
selection replacement. Pasted rich text is flattened to plain paragraphs —
formatting and excess whitespace are dropped, only the words and paragraph
order survive. `看一眼示范` /
`Peek at the model` can pin the exemplar open as a second column while writing
continues; the legend says
`写的时候想看就看，不算作弊。` / `Look whenever you want while writing; that is
not cheating.` Peeking is never recorded or scored.

`写完了` opens a two-column compare: `我的版本` and `目标水平示范`. The attempt
and exemplar use the improvement green/grey grammar, and only those two columns
scroll-sync. The compare is local and instant. One
opt-in button, `让模型点评我的版本` / `Ask the model to review my version`, is
enabled whenever the attempt is non-empty. Its result is a `模型点评` /
`Model review` card above the teaching notes: a verdict chip
(`达到目标` / `接近目标` / `还没到目标`) and one L1 note. It never rewrites the
attempt. `退出` returns to the normal pane; the latest attempt per version is
renderer session state only, so back-navigation restores it and app restart
discards it. There is no attempt history, no document version, no journal event,
and no drill record.

### Improvement layout

A full-width pane below the docbar:

- a toolbar naming `目标水平示范`, the goal level, a change legend, and
  `复制示范文本`; a complete saved improvement also offers `重新生成示范` and
  `自己写一遍` in that toolbar;
- two equally readable manuscript columns: `你的原文` and `目标水平示范`;
- change marking only — wording the model improved is green text on a pale green
  wash, and the wording it replaced is struck in grey. The green marks
  improvement, not correctness; neither colour is an error judgement, and the
  feedback red is not used. Typography glyph variants — straight versus curly
  quotes and apostrophes, dash variants, and ellipses (`...` versus `…`) —
  never count as wording changes, matching the completeness guard's typography
  rule. The legend says
  `绿色标记表示润色后的措辞，灰色删除线表示被替换的措辞。两者都不代表错误。`;
- a collapsible `教学提示` strip with the note count, each note in L1 prose in
  essay order, and `复制教学提示` copying that same order.

The improvement pane's actions are Copy, Improve again, and the `自己写一遍`
practice activity. There is no Accept, Apply, or insert-into-document control.
The pane carries `生成目标水平示范` on the first pass and `重新生成示范` after a
complete saved improvement, beside `复制示范文本`; the action is disabled below
the practice minimum. Writing keeps its own `检查错误` and `生成目标水平示范`
actions in its footer. An incomplete saved improvement keeps its own
`重新生成示范` in the incomplete banner and hides the complete-pane actions; the
practice activity is not offered for it.

## Model text workspace (2026-12-21)

The workspace switch gains a fourth tab, `范文` / Model text
([model-text.md](model-text.md), [ADR-0011](../adr/0011-model-text-fourth-studio-tab.md)):
a read-only model text at the goal level for the document's topic (or of a draft-less
Topics handoff snapshot), its L1 teaching notes, and typing practice. It is
a workspace, not a review mode: it stores no document version, appears in no
version menu, and selecting it never starts a call. A free-writing document
shows the empty panel that points to Topics. The switch is locked while a
model-text run (or a feedback run) streams, exactly as for the review modes.

## Layout and responsive behaviour

- Write mode: one manuscript column, maximum comfortable prose width, no side
  pane. The writing footer spans that column.
- Empty correctness or improvement: the content area holds one centered
  explanation and its explicit action; the writing footer stays with the live
  editor only.
- Correctness mode: marked manuscript on the left, 356px inspector on the right.
- Improvement mode: two manuscript columns, then the teaching-notes strip.
  `自己写一遍` has its own writing state (one column, or two when the exemplar is
  pinned) and a two-column compare state; the activity stacks under 620px like
  the pane.
- **Below 620px** both review layouts stack: correctness puts the inspector
  below the marked text; improvement stacks the original above the exemplar. No
  pane squeezes prose into a narrow strip.
- The existing slim custom scrollbars stay. Every new control uses the visible
  `focus-visible` accent outline; review marks, cards, chips, the mode switch,
  copy actions, and the notes toggle are all keyboard reachable.

## Marks — two tiers, one red

Correctness only:

- No category hues; `--feedback` stays the only red on the writing surface (#7).
- The **active issue** is the only saturated mark: a 1.5px solid underline plus
  a `--feedback-soft` wash. Every other issue is a 1px dotted underline in
  `--feedback-line` (#7).
- Marks carry one **zero-padded order number** (`01`…) as a raised superscript
  after the error text, matching the cards, on the issue's first visible
  fragment in document order. A quote spanning lines (or interrupted by an
  overlap) shows the number once. Numbers stay document-wide when category
  filters narrow the cards; with `显示全部标记` off, only the active issue keeps
  its number. The number is `aria-hidden` and `user-select: none`.
- Hover shows a small dark bubble with category + quote only. `explanationL1`
  never appears on hover.
- Click commits: the card takes selection focus and the mark scrolls into view;
  the caret never moves. Explanations are always inline in every card.
- The inspector foot's `显示全部标记` toggle controls the hairline layer: on by
  default, off hides every mark except the active one. It changes only what is
  highlighted.

Improvement uses none of this mark family; its change marking is display-only:
green for the model's improved wording, grey strike-through for the wording it
replaced.

## The correctness card

Cards are ordered by span start. A card shows index (`01`…), category as a small
text label in `--text-3` (typography, never a hue), the journal chip when
present, then `~~quote~~ → suggestedFix` — the struck quote in
`--text-3`/`--feedback-line`, the fix in ink at weight 600, never italic — with
**Copy** and **Ask** as the card actions. Every card then shows its own
`explanationL1` inline below a dashed rule; selecting a card only changes which
issue is active (#7, #9).

## Saved follow-up Q&A

`Ask` / `追问` opens the saved conversation and composer below that issue's
original explanation; the thread is not always visible. `Hide` / `收起` inside
the opened thread collapses it again. Each question and answer is persisted on
the reviewed correctness version, so threads survive navigation, restart, and an
unchanged re-review that preserves the version and issue ids; a changed draft
leaves old threads on their original version.

The answer is explanatory L1 prose. It is grounded in the immutable reviewed
text, the exact quote, suggested fix, original explanation, the profile's
L1/target language, and the earlier thread. One issue has at most one live
follow-up run; retry reuses the latest unanswered question and never duplicates
it. A failed or cancelled run keeps the saved question with `重试`; success
appends exactly one assistant message.

## Movement and filters

A document-order queue in the correctness inspector: `‹ 3 / 12 ›` plus `j` /
`k`. Prev/next move the inspector and the active mark, never the caret; card →
mark and mark → card both scroll the counterpart into view. At `12 / 12` next
disables, with no congratulation and no score.

Category chips use the exact strings from the current run, with counts; they are
never canonicalised and never merged across runs. A chip narrows the card list
only — the queue and counter stay document-wide. Selecting an issue whose
category is filtered out resets the filter to `全部`.

## Settle choreography

Streaming is status only: the loading overlay, a 2px hairline, a locked editor,
and `取消` as the only exit. Correctness may show the live issue count;
improvement says `正在生成目标水平示范…` and counts nothing. At settle the result
appears once, complete. A correctness settle makes the first issue active
without stealing focus or jumping the page; an improvement settle opens the
two-column view with notes expanded.

Correctness files journal events at settle: new issue ids append `issue`
events, surviving ids keep their address, and a changed correction on a replaced
report appends `issue_revision`. The inspector foot states
`已自动记入错题本 · N 条`; a reused report hides the line because the click
filed nothing. An empty correctness report is a success: `0 个待修改`, no marks,
no green, no `issue` events, and one `level` event.

Improvement settles one immutable version and nothing else. It never shows a
filing line and never announces journal activity.

## Level impression

Only inside a correctness report's `本轮小结`: `summaryL1` plus
`估算等级 X · 仅供参考`. Never per card, never a badge in the docbar. The
estimate is informative; it never touches the profile's level or the
improvement's goal level (#7). Improvement shows the learner-selected goal level,
not an estimate.

## Versions are self-contained

In review the docbar carries a version control (`v3 ▾`) listing
`vN · mode · word count · reviewedAt` with `当前`. Selecting a version switches
the active workspace and mode and swaps the whole snapshot, so a report never
floats over text it was not computed on. There is no side-by-side compare in correctness; switch
and read is the v1 compare. Improvement's original/improved pair is inside one
version, not a comparison of two versions.

`写作` in the workspace switch edits the working draft; the next correctness
settle appends a new version for changed text and replaces the report for
unchanged text (or reuses it without a call). The stored version is the flat snapshot addressed by
`documentVersionId` (#4, #9). Versions are never individually deleted; they live
and die with their document (#9). An optional per-issue `discussions` map on a
correctness version holds saved Q&A threads.

Legacy versions have no `mode` and read as full correctness reviews. Legacy
issues are correctness issues. No legacy file is rewritten on read. A startup
migration renames stored goal-level versions from the old `refinement` mode and
payload key to `improvement`, preserving text, notes, ids, timestamps, goal
levels, and unknown fields; a read-time normalizer covers a skipped or failed
pass. Journal events and historical logs are never rewritten.

## New essay

`＋新文档` in the docbar's `⋯` menu opens the new-document panel: title, type
(`自由写作 | 练习`), and the practice minimum. It is specified in
[new-document-panel.md](new-document-panel.md) (#7, #11).

## Accessibility

Marks are focusable buttons whose accessible name carries index, category, and
quote; cards are focusable; every explanation stays in the reading order.
Filter chips, the mode switch (which marks the visible workspace), and
`显示全部标记` expose `aria-pressed`; the teaching-notes strip exposes
`aria-expanded`; one polite live-region announcement per settle, selection,
version switch, mode switch, and copy. `j` / `k` act only
when focus is outside fields; Esc closes the summary popover, the version menu,
and the new-document panel. Hover is never the only route to anything, and every
state is text, never colour alone.

## Tokens

Paper unchanged apart from the improvement green pair; `--feedback` remains
correctness's only red in the writing surface. The report chrome reuses
`--surface-panel`, `--surface-card`, `--line`, and `--text-*` (#4, #7, #9).
Improvement's change marking uses `--improve-inserted` on
`--improve-inserted-soft` for improved wording, and `--text-3` / `--line-strong`
for replaced wording. The suggested fix never uses italics in any script;
weight 600 and ink alone (#7, #8, #9).

## Data and IPC implications

- `feedback:start` carries an explicit `mode: 'correctness' | 'improvement'`.
  An improvement re-run may also carry an optional `reason`; main trims and caps
  it, sends it to the prompt, and stores it on the settled payload. `state` and
  `cancel` carry profile/document/run ids only.
- `improvement:shadowJudge` starts one opt-in judgement for a complete
  improvement version. The renderer sends the ids, the attempt, and a
  renderer-generated run id; main reads the version, profile, connection, and key
  and returns the renderer-safe state. `state` and `cancel` address the run id.
  The attempt is renderer session state; it is never persisted, filed, or logged.
- A correctness version stores id, documentId, reviewedAt, text, issues,
  optional `reviewKind: 'revision'`, optional `revisionOf`, optional
  `resolvedIssues`, summaryL1, framework-qualified estimatedLevel, wordCount,
  model, optional effort, elapsedMs, and the optional discussions map. A full
  review omits `reviewKind`; that is the legacy default.
- An improvement version stores mode `improvement`, the original text, `issues: []`,
  wordCount, model, optional effort, elapsedMs, and
  `improvement: { text, notesL1, goalLevel, notesWithheld?, reason? }`. It has no
  summary or estimated level and never carries discussions. `notesWithheld` is
  optional and counts notes dropped for invented quotes; absent means none were
  dropped. `reason` is the optional trimmed re-run guidance; absent means the
  learner ran it without one. Both fields are legacy-safe and never rewrite old
  documents.
- The document schema accepts both shapes and treats an absent mode as
  correctness and an absent reviewKind as a full review. Shared helpers
  (`reviewModeOf`, `reviewKindOf`) are the single read-side default.
- A correctness revision that leaves a prior issue with a still-occurring quote
  unaccounted for is an invalid output; no version or journal event is written.
  A prior issue whose exact quote is gone is inferred resolved, and a re-quoted
  prior issue without `priorIssueId` keeps its prior id.
- Improvement settle writes one version through the document store and makes no
  journal call. The shared completeness validator runs before commit and again
  before settle, so an incomplete model, a `length` finish, or placeholder
  content never writes. A per-note quote failure withholds only that note and
  records the count; the exemplar still commits.
- The renderer never calls a model, reads a file, or aggregates. Existing
  improvement versions are assessed on read only; the startup migration rewrites
  only the old mode and payload key, never prose or teaching notes.
- Issues remain the shared `IssueSchema` (`id`, `quote`, `start`, `end`,
  free-form `category`, `suggestedFix`, `explanationL1`).
- The `见过 N 次` read is a typed IPC query over the journal; the renderer never
  reads files or aggregates (#7, #9).

## Copy

Correctness chrome: `检查错误`, `重新检查`, `个待修改`,
`完整检查`, `修订检查`,
`正文未变 · 已复用上次检查`, `已解决 N 条上次的问题`, `上次未改完`,
`显示全部标记`,
`见过 N 次`, `本轮小结`, `估算等级 X · 仅供参考`,
`已自动记入错题本 · N 条`, `显示全部标记`, `追问`, `收起`, `发送`.
The docbar's `写作` workspace tab is the route back to the live editor; the
report's `重新检查` sits in its summary, and Writing's `检查错误` sits in its
footer. An empty revision shows
`上次检查的问题都已解决。这次检查没有发现新的错误。` /
`The issues from the last check are gone. This check found no new errors.`

Empty review workspaces: `还没有检查错误`, `还没有目标水平示范`, one sentence
naming what the mode will show, then the explicit `检查错误` /
`生成目标水平示范` action. The panel never starts a call by itself and mirrors
the practice gate when the minimum is not met.

Improvement chrome: `目标水平示范`, `生成目标水平示范`, `重新生成示范`,
`目标水平示范（只读）`, `你的原文`,
`目标 {{level}}`, `绿色标记表示润色后的措辞，灰色删除线表示被替换的措辞。两者都不代表错误。`,
`复制示范文本`, `教学提示`, `N 条`, `复制教学提示`,
`正在生成目标水平示范…`. An incomplete legacy improvement adds
`示范不完整` / `Incomplete improvement`, its explanation, and
`重新生成示范` / `Improve to goal level again`; Copy stays visible but disabled.

The re-run strip adds `再改提示（可选）` / `Re-run guidance (optional)`, the
placeholder `比如：更正式一些，或再短一点` / `e.g. more formal, or a little
shorter`, `按这个提示重新生成` / `Regenerate with this guidance`, `取消` /
`Cancel`, and the stored line `再改原因：“{{reason}}”` / `Re-run reason:
“{{reason}}”`.

`自己写一遍` chrome: `自己写一遍` / `Write your own version`, `我的版本` /
`Your version`, `看一眼示范` / `Peek at the model`, `收起示范` / `Hide the
model`, `写的时候想看就看，不算作弊。` / `Look whenever you want while writing;
that is not cheating.`, `写完了` / `I’m done`, `退出` / `Exit`,
`让模型点评我的版本` / `Ask the model to review my version`, `正在点评你的版本…`
/ `Reviewing your version…`, `模型点评` / `Model review`, `达到目标` / `At goal
level`, `接近目标` / `Close to goal`, `还没到目标` / `Not yet at goal`, and
`再试一次` / `Try again`.

The `~~quote~~ → suggestedFix` diff is rendered inside a correctness card; the
struck quote and fix are text, not a new control (#7). Follow-up UI chrome ships
in `en` and `zh-CN`; answers and teaching notes are written in the profile's L1.

## Not decided here

From #7, deferred and now specified elsewhere: journal browsing and stats (#9),
drill material and reuse (#10), topic candidates and reroll (#11), and settings,
logs, and connection editing (#12). This file does not reopen them.

Still unspecified or deferred on this surface:

- span selection / edit-mode issue rebasing (`选中原文`) (#7);
- document title renaming after creation;
- a user-selected improvement goal level separate from the profile level. v1 uses
  the profile's goal level and records it on the version.

## Coherence notes

- **Resolved at assembly:** the old per-issue material/optional proposal is
  replaced by the two explicit modes; no issue carries severity or optionality.
- **Resolved at assembly:** unchanged correctness text reuses the saved report
  with no call and no journal event; changed text is a revision check against
  the latest correctness report.
- **Resolved at assembly:** improvement never files journal events and never
  changes the draft; its exemplar is copyable only.
- **Additive:** #2's docbar "only document identity and studio actions" is the
  baseline; the mode switch, version control, and #4's read-only pill are studio
  state, not a reopening of #2's role for the bar.
- **Amendment (2026-12-01):** the visible workspace still owns its action, but
  the action now sits inside that workspace — Writing's footer, the correctness
  summary, the improvement pane — not in the docbar. The docbar keeps identity,
  version, workspace switch, and `⋯` only; `查看结果` and `查看反馈` are gone,
  and `重新检查` covers unchanged text by reusing the saved report with no model
  call. See [ADR 0004](../adr/0004-workspace-actions-live-in-the-workspace.md).
