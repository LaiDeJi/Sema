# Journal and stats

Source: [#9](https://github.com/LaiDeJi/Sema/issues/9), including its
"settled with the user" comment and the follow-up that added practice marks and
false-positive exclusions. Cross-references: #2 (rail), #4 (call states),
#7 (studio filing), #10 (drills and practice records), #11 (topics read),
#12 (settings and level edits).

## Scope

错题本 is one page: an all-time header, a stats band, and the event list. It is
the append-only record of feedback, the source of the top-category read for
topics and drills, and the place where a false positive is excluded and a level
suggestion is accepted or ignored. It never writes a document. The only journal
writes it initiates are the explicit exclusion/undo events; the only profile
write it initiates is an explicit level apply (#9).

## One ledger, one range

- The all-time header reads `42 条错题 · 9 次批改` in the resolution; the
  settle's exclusion follow-up uses `42 条记录 · 2 条已排除` (#9).
- A stats band sits full-width above the ledger, then the event list (#9).
- One range control — `近 8 周 / 近 6 个月 / 全部` — applies to both the stats
  and the list. The page opens at `近 8 周`, so the read on screen is the
  default read. The band states its range and the review count; it does not
  compute an average. The header keeps the profile's all-time totals. The list
  states the filtered count (#9). Level events never render as journal rows;
  they feed the band only (#9).
- There is no separate stats screen and no right-hand stats sidebar: the band is
  full-width so category rows and their bar strips get the room a 300px rail
  would not give them, and the list stays one reading column. At 1024 the band
  keeps two columns; it stacks only below 700px (#9).

## Grouping and filters

- `按时间` (default) groups by local calendar month; `按类别` groups by the exact
  trimmed category string the model wrote, ranked by count then recency.
  Category groups are collapsible; the top group opens when the view is entered,
  and a category filter opens its group. There is no `按文档` view: the source
  document and version live in each row and in the studio's version history; the
  journal is about patterns, not essays (#9).
- Filters are the range, one exact category (stats rows and a select both set
  it; clicking the selected row clears it), and free text over quote, fix,
  category, explanation, and document title. The filter line states what is
  active and clears it (#9).
- No severity, no confidence, no "resolved / mastered" state, no SRS, no date
  picker, no editing or deleting events (#9). Exclusions are append-only events,
  not a mutable status (see below).
- Free text is debounced before the IPC read, and a ledger longer than 50 rows
  renders one page with `显示更多`; group counts remain the full counts. This
  keeps a long history responsive without a second, scroll-virtualised reading
  mode.
- Categories are not canonicalised or merged. The band carries
  `类别由批改生成，叫法可能不同；统计按原文分组，不做合并。` The prompt asks
  for a short, stable L1 label, but the journal never invents a taxonomy (#9).
- The stats band always shows the full range distribution and highlights the
  selected category; selecting a category never changes the stats, only the
  list (#9).

## Stats band without a chart library

- Ranked rows of exact categories: name, tabular count, and one 6px bar per week
  (near 8 weeks) or per month (6 months / all), on a shared scale. The current
  bucket is dark and marked `未完整` in its title. Counts are the datum; the bars
  are the trend (#9).
- Top six categories, then `另有 N 类 · M 条`; the rest are available in the
  category filter. No SVG, canvas, chart library, or category hues; ink and
  `--line` only (#9).
- Each row is a button whose accessible label carries every bucket's count; the
  bars are `aria-hidden`; hover titles are never the only route. The same read
  is the source for the rest of the loop, not a picture beside it (#9).

## The event and the link back

- Collapsed: date · category · struck quote → suggested fix · source
  document/kind/version with `打开原文` (#9).
- Expanded: the L1 explanation and the source sentence with the error span
  marked, plus `打开原文 · version`, `练这一类`, and `复制改法` (#9).
- The exact link is `documentId + documentVersionId + issue id`: it opens the
  current report in the studio at that issue, with the active mark scrolled
  into view, the matching card expanded, and the other cards in the report.
  The rail keeps 错题本 current — the snapshot is a detail of the journal, not
  a switch into the live studio — and `返回错题本` restores the journal's
  filters, grouping, expanded row, and scroll position (#9).
- The stored version is the canonical current report. An unchanged-text
  re-review can change a correction without creating a new version; a surviving
  issue id keeps its id and its original `issue` event address. The correction
  is appended as an `issue_revision`, so this row and `打开原文` show the same
  fix and explanation as the studio report. An issue absent from the new report
  gets an `issue_retraction`; it leaves the live list, stats, and drills, while
  its old event remains in the ledger as history. Neither event is edited or
  deleted (#9).
- If the exact version is no longer present, the event does not fuzzy-match:
  the row keeps the snapshotted document title, quote, fix, and explanation, and
  says `原文已不可用 · 记录仍保留`. There is no fuzzy re-anchoring and no
  "delete this mistake"; the journal is append-only (#9).

## False-positive exclusions (settled after the prototype review)

The `标记为误判` action in an expanded row opens one small second-opinion run:
`正在请模型复核…` (status only), then `模型认同：不是错误` or
`模型坚持：有错` with a short reason in the profile's L1. The user's
`仍然排除` / `保留这条` is final; `保留这条` writes nothing (#9).

The call is a lightweight run in #4's frame. Its snapshot is the event's stored
sentence + span; it is status-only, cancellable, settles once as
`认同 / 坚持 / 不可用`, and retries manually. It writes no version, document,
or event. An offline or failed call is the `不可用` outcome and never blocks
(#9).

- Exclusion appends an `exclusion` event with outcome
  `agreed | disagreed | unavailable`; the row moves to an `已排除` section with
  a badge, the recorded second opinion, and `撤销排除` visible both collapsed
  and expanded. Undo appends an `undo` event — no call, no re-ask. A failed or
  offline call shows `这次没能复核` and offers `照样标记` (outcome
  `unavailable`); it never blocks (#9).
- Excluded records stay visible but leave stats, the 8-week top-category read,
  and drill building. The header says `42 条记录 · 2 条已排除`, the band says
  `已排除 2 条`, and the drill range says
  `计入练习的 40 条（已排除的 2 条不参与）` (#9).
- The last decision per target wins, nothing is deleted, and index rebuild
  replays it (#9).

## Practice marks (settled after the prototype review)

A journal row carries a quiet `练过 n 次` in its meta line, after the category:
plain 9.5px `--text-3` text with a dot separator — no pill, bracket, colour,
icon, or outcome. It is a historical count, not a state, and deliberately never
becomes `最近改对` / mastered. n is the number of drill rounds whose record
included the event, read from `drills/<sessionId>.json` `sourceEventIds`
(rounds, not attempts). Main computes the marks and attaches them to
`journal:list` rows at read time; the drill records remain the only store. It
shows collapsed and also on an excluded row; it never changes journal ordering
(#9).

This reverses the original resolution's "no marker" note; the revisit condition
(a practice-history surface on #10) is now part of v1 (#9, #10).

## Level impressions — a suggestion, never an edit

One level impression is recorded per settled feedback run, even when the run has
zero issues or an unchanged text, and it carries the framework (`CEFR B2`,
`JLPT N2`, …), never a bare level (#7, #9). The band reads only each essay's
**first settled analysis**: re-reviewing an improved draft files more `level`
events (and the studio still shows every run's estimate), but those later
estimates never enter the band, so an improvement loop cannot skew the evidence
toward the improved text. The journal stays append-only; this is a read-side
dedupe, and existing ledgers reproject automatically. The dedupe runs on visible
events, so a review-retracted first analysis hands first place to the essay's
next valid review. It is per document and runs before the framework filter, so a
later re-review under a changed target does not replace the essay's first
analysis.

The band shows the first analyses of the last six essays within 90 days for the
profile's framework, under a header naming only the goal level
(`目标水平：B1`) — the one level the learner wants to write at. The six slots
are estimates, labelled 首次估算 in the evidence, aria, and slot titles, and
describe where essays currently read. A suggestion appears only when at least
five of those six point at one
band above the goal level and the six span at least 14 days; estimates at or
below the goal level stay visible as evidence but produce no suggestion and no
action. It moves one step up only (even when the estimates point farther
above), states the evidence
(`最近 6 篇里，有 5 篇的首次估算 … 你的目标水平是 B1.`), and offers `提高到 B2` /
`先不改` (#9).

Apply is an explicit user action that writes the goal level; `撤销` reverses
it; `先不改` suppresses the same suggestion until five further essays' first
analyses, with `重新查看` available. Nothing is written without the click.
Impressions from another framework are excluded (e.g. after a target change);
changing the goal level does not rewrite old events. The card says estimates
are informative and never change the goal level on their own (#9). The
90-day/6-essay/5-of-6/14-day/one-step thresholds are confirmed in the settle
comment.

## Studio, drills, and topics

- The studio files `issue` events automatically at settle (#7); the journal
  never writes the document (#9).
- `开始专项练习` in the header opens the drill's range screen with `常错优先`;
  `练这一类` on a journal row opens it with `自己挑` and that row's category.
  The journal deliberately does not pass its current search or range to the
  drill: the drill has its own scopes, set building (normalise and dedupe by
  sentence and by category + quote; #10 later settles 3/6/12 rather than "at
  most six"), generation, judgment, and `profiles/<id>/drills/<sessionId>.json`
  records; it never writes `journal/events.jsonl` (#9, #10).
- The handoff card states the scope, the dedupe rule, and
  `练习记录存在本机；不会改文档，也不会写错题本`, and stops there — the session
  belongs to #10 (#9).
- Journal rows now carry the `练过 n 次` marker (above), fed by drill records;
  the original "no marker" decision was reversed in the settle (#9).
- The canonical top-category read for topics (#11) and for the drill's
  `常错优先` is the same 8-week window the journal page opens on. It exposes only
  category names + counts, never sentences. The page's 6-month/all ranges are
  inspection; they do not change what generation sees, and the header action
  stays `开始专项练习 (常错优先)`, not a filtered "practice exactly this view"
  (#9, #10, #11).

## States and language

- Empty profile: 0 counts, a quiet stats/level empty state, six dashed evidence
  slots, and no drill action (#9).
- No results: the stats stay honest for the range and the list says
  `没有符合条件的错题` with `清除筛选` (#9).
- Missing original: the snapshotted title, quote, fix, and explanation remain
  usable, and `练这一类` still works (#9).
- Examples: 陳 is 中文 → 日本語 on JLPT (four impressions, three N2,
  `再积累 2 篇`); 佐藤 is 日本語 → English on CEFR with a Chinese UI, so Japanese
  categories and explanations sit under Chinese chrome, and English target
  prose. That is the content/UI split: chrome follows the UI language,
  categories and explanations the L1, quotes the target. CJK is not
  faux-italicised; Paper's one red is reserved for the error-marking family —
  feedback marks, drill target spans, call failures, progress pips — never a
  category hue. All chrome strings are i18n keys; generated content never is (#9, #10).
- The drill prototype's 佐藤 is 日本語 → 中文; this page and topics use
  日本語 → English. Both are deliberate demo variants; the split rule is the
  same (#9, #10, #11).

## Rejected for v1

A separate stats screen or a 300px stats sidebar; a chart library, SVG/canvas,
or a ranked bar chart without time; category hues; a `按文档` group;
canonicalising or merging free-form categories; mastery, SRS, "resolved"
checkboxes, or per-event status; editing/deleting events or a fuzzy source
fallback; a modal level prompt or any automatic level write; passing the
current search/range to drills; a one-sentence drill entry; a drill-result
marker on journal rows (#9). The marker rejection was reversed by the settle
(practice marks are in v1); the other rejections stand.

## Contract implications

1. `FeedbackSchema.estimatedLevel` becomes `{ framework, level }`, with the
   level catalog in `packages/shared/src/levels.ts` (#3, #9).
2. `JournalEvent` becomes a discriminated union (#9):
   - `issue` adds `kind: 'issue'`, `documentVersionId`, `documentTitle`,
     `documentKind`, and, for #10, the immutable `sentence`,
     `sentenceStart/End`, and the target span within that sentence;
     `issue.start/end` remain for the studio's version.
   - `level` adds `kind: 'level'`, `documentVersionId`, `framework`, `level`;
     every settled review writes one, including zero-issue and unchanged
     reviews.
   - `exclusion` adds `targetEventId`, `action: 'exclude' | 'undo'`,
     `outcome: 'agreed' | 'disagreed' | 'unavailable'` (exclude only),
     `reasonL1?`, `at`; the last decision per target wins, nothing is deleted,
     and index rebuild replays it.
   - `issue_revision` adds `kind: 'issue_revision'`, `documentVersionId`,
     `targetEventId` (the original filing), and the complete current `issue`.
     It is appended when a surviving issue's quote, category, suggested fix,
     or L1 explanation changed (including a legacy alias that needs the current
     issue id); event ids stay stable for exclusions, practice counts, and
     drill source links.
   - `issue_retraction` adds `kind: 'issue_retraction'`, `documentVersionId`,
     and `targetEventId`; it marks an issue absent from the latest report. The
     projection hides it from rows, stats, and drills, but the event remains.
   - The event keeps `v`, `id`, `profileId`, `documentId`, `filedAt`,
     `source: 'feedback'` (#9).
3. Document versions are first-class flat snapshots: id, documentId,
   reviewedAt, text, issues, summaryL1, estimatedLevel, wordCount, `model`
   (the modelId at review time), and `elapsedMs`. They are addressable by
   `documentVersionId`, and the journal's source link resolves to one (#4, #9,
   #12). Versions are never individually deleted; they live and die with their
   document.
4. Typed IPC, main-process only: `journal:list` (range/category/query/cursor)
   carries `excluded`, the outcome, and the main-computed practice count;
   `journal:stats` (range → totals, reviews, buckets, exact categories with
   per-bucket counts, other), `journal:levelImpressions` (framework, 90d, 6 →
   impressions + suggestion + dismissal), `journal:topCategories` (8-week
   window, limit 3, names + counts only), `journal:resolveSource` (event →
   version/issue availability), plus `profile:update`, the one partial-update
   channel, for goal-level apply/undo and the level-suggestion dismissal
   `{ at, framework, level }` (#9, #12). Goal-level apply/undo asks before clearing a saved Topics batch;
   dismissal and review do not change the goal level. Exclusions add
   `journal:secondOpinion({ eventId })`, `journal:exclude`, and
   `journal:unexclude` (#9 follow-up).
5. A pure `suggestLevel(impressions, goalLevel, now)` belongs in
   `packages/shared` with schema tests; the renderer does not duplicate the
   rule (#9).
6. `ProfileSettingsSchema` gains
   `levelSuggestionDismissal?: { at, framework, level }`; the goal level itself stays
   the framework-scoped value from #3 (#9).
7. Data stays portable: `journal/events.jsonl` append-only,
   `documents/*.json` versions, `index.db` derived and rebuildable (stats must
   reconstruct from the events alone), `drills/<sessionId>.json` from #10.
   Weeks are local Monday-start; the current week/month is marked partial (#9).
8. The event's title/kind and sentence snapshot let a deleted document still
   read and still feed `练这一类`; snapshots stay (#9).
9. i18n: all chrome keys en + zh-CN; category and explanation content in L1;
   target/L1 `lang` per run; CJK not italicised (#9).

## Upgrade reconciliation

The installed app may already hold a report whose journal was written before
replacements preserved corrections. Before every journal list, count, stats,
detail, seen-count, and drill read, main runs one idempotent reconciliation over
every stored document version; it is serialized with settle so neither sees a
half-committed pair (#9).

- A current issue is matched to its original `issue` event by
  `documentVersionId + issue.id` first. A legacy replacement that changed ids
  falls back to normalized quote + exact absolute span + exact trimmed category
  within the same version, one-to-one and only for an event whose id is absent
  from the current report.
- A matched filing whose quote, category, suggested fix, or L1 explanation
  differs appends one `issue_revision` targeting the original event. The event
  id stays the stable address, so exclusions and practice counts remain
  attached; the revision carries the current issue id as well.
- A current issue with no matching event appends one normal `issue` event built
  from the version's `reviewedAt` and `text`.
- An original filing no longer represented in the stored report, and not adopted
  by the legacy fallback, appends one `issue_retraction`. An already retracted
  filing is never retracted twice.
- Existing lines are never edited or deleted, and the append is one atomic
  journal write. A second run plans nothing. Deleted documents keep their
  history and are not retracted.
- List rows, detail resolution, stats, `见过 N 次`, and drill candidates all
  read the replayed projection, so the report, 错题本, and drills show the same
  current correction.

## Copy

Settled Chinese strings include: `近 8 周`, `近 6 个月`, `全部`, `按时间`,
`按类别`, `42 条错题 · 9 次批改`, `42 条记录 · 2 条已排除`,
`类别由批改生成，叫法可能不同；统计按原文分组，不做合并。`,
`没有符合条件的错题`, `清除筛选`, `原文已不可用 · 记录仍保留`, `打开原文`,
`练这一类`, `复制改法`, `另有 N 类 · M 条`, `未完整`, `目标水平：B1`,
`最近 6 篇里，有 5 篇的首次估算 … 你的目标水平是 B1.`, `提高到 B2`, `先不改`, `撤销`,
`重新查看`, `再积累 2 篇`, `练过 n 次`, `已排除`, `撤销排除`, `标记为误判`,
`正在请模型复核…`, `模型认同：不是错误`, `模型坚持：有错`, `仍然排除`,
`保留这条`, `这次没能复核`, `照样标记`, `已排除 2 条`,
`计入练习的 40 条（已排除的 2 条不参与）`. English copy is written during
implementation; `en` is the fallback language.

## Not decided here

From #9, deferred and now settled by the ticket's own later comments:
false-positive correction, practice markers, practice history, and the deleted-
document policy. The only deferred category item that remains is a **manual
merge/rename tool, planned post-v1**; exact strings stay in v1 (#9). Other
surfaces are specified elsewhere: drill sessions (#10), topic generation (#11),
settings and the manual level control (#12), the writing surface (#7), and this
consolidated spec (#13).

Still unspecified on this surface:

- virtual scrolling beyond the 50-row page and 显示更多 control. All other
  items above are settled.

## Coherence notes

- **Resolved at assembly:** every settled review files one `level` event,
  including zero-issue and unchanged reviews. An identical report files no
  issue events; a replacement report files only revision/retraction/new-id
  events, never a duplicate occurrence (#4, #7, #9).
- **Resolved at assembly:** versions use the flat `documentVersionId` model;
  there is no `vid`/`ranAt`/nested `report` (#4, #9).
- **Resolved at assembly:** `profile:update` is the one partial-update channel
  for level writes and the level-suggestion dismissal (#9, #12).
- **Superseded, not open:** #9's "at most six" drill set is superseded by #10's
  3/6/12 choice; #10 is normative.
- **Resolved at assembly:** one red hue, one meaning — the error-marking family
  (#4, #9, #10).
- **Settled after assembly:** level events feed the band only, with no computed
  average; practice marks are attached to `journal:list` by main; versions are
  never individually deleted; the second opinion is a lightweight run; the flat
  version carries `model` + `elapsedMs` (#9).
- **Demo variants:** the drill prototype's 佐藤 is 日本語 → 中文; this page and
  topics use 日本語 → English. Both are deliberate (#9, #10, #11).
