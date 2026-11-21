# Topics

Source: [#11](https://github.com/LaiDeJi/Sema/issues/11), including its
"settled with the user" comment. Cross-references: #4 (call states), #7
(new-document panel), #9 (8-week top-category read), #10 (drills versus
topics).

## Scope

选题 generates fresh practice prompts from the profile and the journal's top
categories. It does not reuse the user's sentences — that is drill mode — and
it does not bypass document creation: a chosen topic prefills the existing
new-document panel (#11, #10).

## The generator asks for nothing mandatory

Entering 选题 is the intent: one batch starts immediately, three candidates
settle at once (status only, no partial cards, per #4). The generator infers
the target language, L1, level band and its target length, the profile's
scenarios, the journal's top three categories (the same counts the journal page
shows), topics already used by practice documents, and, on a reroll, the
prompts currently on screen (#11).

The only input is one optional refinement behind `调整`: a scenario pin **or**
one free-text request, not both. A second knob fights the first — a request
already carries its form (`写一封邮件，说明延期`), and a pinned scenario already
fixes it (#11). The basis line is always visible and expands to name every
inferred input, including `不读取你正在写的正文` (#11).

Empty journal: still three candidates, but the why-line switches to level +
scenario and no focus chip is shown. No scenarios selected: level-appropriate
general topics with `未选题材` (#11).

The top-category read is the journal's canonical 8-week window, exposed as
category names + counts only, never sentences (#9, #11).

## Candidates: one batch of three full-width rows

Not one at a time, not a grid, not a carousel. Three is the comparison ceiling
— enough for variety, fewer than a feed, and usually one row per profile
scenario. Rows are full width because the prompt is prose to judge, not a
thumbnail; three columns would compress the target-language text and make
CJK/other scripts harder to scan. A stack also keeps positions stable when one
row is replaced, so nothing reshuffles (#11).

Each row carries: index, scenario, one focus category with its journal count,
suggested target, the target-language title and prompt, one L1 why-line, and a
read-only model sentence with an L1 gloss behind `看一个句型`. In the default
batch the three rows take three different scenarios and the top three journal
categories in frequency order (one per row); a pinned scenario still spreads
across categories where the scenario permits it. The model sentence never
enters the document and is never auto-inserted. Candidates are shown in the
order returned and never re-sorted. A batch that comes back with one or two
candidates renders as returned; it is never padded with duplicates (#11).

## Reroll: both, and a run never destroys the old batch

- `换掉` replaces one row in place, same scenario and focus, with the other two
  untouched (#11).
- `换一批` replaces all three: the old batch stays visible and dimmed under the
  status line until the new one settles; cancel restores it unchanged (#11).
- A successful `换一批` leaves `上一批` in the page header as a one-step undo;
  single-row replacements are not versioned. `上一批` disappears when the
  refinement changes, because the old batch answers a different brief (#11).
- Failures keep the current batch usable, name the reason only (raw provider
  text stays in the local log), and offer `重试` / `检查连接`; no partial cards
  (#4, #11).
- Leaving 选题 cancels an in-flight run. The batch is session state, not a feed
  (#11). This conflicts with #4's general run model; see the coherence notes.

## Freshness

A chosen topic is stored on its practice document under a stable topic key; the
generator receives every used key for the profile and excludes them. The
current batch and the same-session reroll also exclude their visible prompts.
Rejected candidates are not persisted — only chosen topics are. There is no
topic archive and no "save for later" shelf in v1. A batch is session-only, so a
restart starts fresh; the document is the durable object (#11).

## Handoff: the topic prefills the new-document panel

`用这篇` does not open a special creation path. It opens #7's new-document panel
already filled in: title (editable), the level's suggested target (editable
50–2000, `词` for Latin-script targets and `字` for CJK), and the topic block
(prompt + why). `开始写作` writes one practice document and opens the studio
(#11).

Title, prompt, why, scenario, focus, and generated-at are document metadata,
never TipTap body: the body starts empty, and neither the word count nor
feedback can see the prompt. The candidate title is the document's default
title; the panel can change it. One candidate maps to one document — a started
row shows `已开始 · N 词` and `继续写`, which opens that document, and choosing
the same topic again opens the existing document rather than duplicating it
(#11).

The suggested target is editable at handoff; this was an open question and is
settled as drafted (#11). `documents:openOrCreateFromTopic` is idempotent for
the same `topic.key` (#11).

## Studio after handoff

- Docbar: `练习 / title / 练习`; kicker:
  `练习 · scenario · 目标 N 词 · 0 词` (#11).
- The prompt and why sit in a collapsible `题目` block above the writing
  surface; the brief is expanded on creation and collapsed when reopening a
  started document (#11).
- The inspector starts blocked with `先写满 N 个词再获取反馈。还差 M 个。` and
  `获取反馈` stays disabled until the target — blocked, not failed (#11).
- No rewrite, no starter insertion; feedback remains #7
  ([feedback-studio.md](feedback-studio.md)).

## States and language

The prototype's scene switcher covers default, first-run/empty journal, first
generation, batch reroll with the old batch retained, single-row reroll,
failure with retry, adjustment, a free-text request (the authored 京都旅行
example), a rerolled batch with undo, the handoff panel, the empty and
in-progress studio, the word-target gate, a return to a started batch, and two
non-English pairings (佐藤, 日本語 → English A2; Ana, English → 简体中文 HSK 3)
to prove prompts stay in the target language and why-lines in L1 (#11).

**Open conflict.** #11 says "UI copy stays simplified Chinese; scenario labels
and chrome are separate from generated content." The product rule is
profile-scoped `en` + `zh-CN` chrome with English fallback (#3, #4, #9, #12);
the sentence appears to describe the prototype. Reopen #11 to scope it. The
settled content split is: prompts and the model sentence in the target
language; why-lines in L1; scenario labels and chrome from the UI language;
generated content never an i18n key (#11).

**Open conflict.** #11's contract examples say "B1 150 词, A2 100, HSK 3 150
字"; the per-framework table in #4/#7 is A1–C2 `60/80/100/150/200/250`, so B1 is
100 and A2 is 80. Reopen #11 to correct the examples; the table is the source.

## Rejected for v1

One candidate at a time or a carousel (hides the choice, adds navigation); a
2×2/4–6 grid or an endless feed (comparison collapses, text gets crammed); a
pre-generation form for type/difficulty/length/focus (duplicates the profile
and turns topics into drills); streaming half-written cards (#4); reroll-all
only (loses two good rows) or reroll-one only (three clicks to refresh a
batch); a topic-only creation dialog that bypasses the new-document panel;
putting the prompt into the TipTap body; auto-inserting the model sentence;
persisting rejected candidates; letting the user hand-pick the focus category
(that is drill territory) (#11).

## Contract implications

- `packages/shared` gains Zod schemas: `TopicCandidate` (`id`, `title`,
  `prompt`, `scenarioId`, `focusCategory?`, `whyL1`, `starter?: { text,
glossL1 }`, `targetWords`, `unit`), `TopicBatch` (`id`, `createdAt`, `basis`
  with level, languages, scenarios, top categories and used-topic count,
  `candidates` 1–3), and `TopicGenerateRequest` (`profileId`, `count: 1 | 3`,
  optional `scenarioId` **or** `request`, `excludeCurrentKeys`,
  `excludeTopicKeys`). Main builds the prompt from the profile and journal; the
  renderer sends only ids, options, and the current batch keys, never profile
  data or stats (#11).
- IPC: `topics:generate` (invoke) with progress and cancel following #4's
  rules; one settle, status only. Reroll-one is the same call with `count: 1`
  and a pinned scenario/focus slot; reroll-all is `count: 3`. A used-topic
  create is idempotent: `documents:openOrCreateFromTopic` returns the existing
  document for the same `topic.key` (#11).
- Document metadata: `kind: practice`, `scenarioId`, `targetWords`, `unit`, and
  a `topic` block (`key`, `title`, `prompt`, `whyL1`, `focusCategory?`,
  `starter?`, `generatedAt`). The prompt is metadata, not content. The derived
  index can query by topic key; one (profile, `topic.key`) pair is one document
  (#11). **Open conflict:** #4 names `wordTarget` and `scenario`; see
  [new-document-panel.md](new-document-panel.md).
- Dedupe reads practice documents' `topic.key`; no new `topics/` file, no
  append-only topic journal. If a batch cache is added later it is rebuildable
  and never the only copy (#11).
- Journal input is the same top-N read the journal page uses — the 8-week
  canonical window — with category names + counts only, never the user's
  sentences (#9, #11).
- Level and target reuse the per-framework table from #4/#7; the topic carries
  the suggested target, the document stores the final one. i18n keys cover the
  surface, states, and panel; generated prompts and why-lines are content, and
  scenario labels come from settings, so no language taxonomy is hard-coded
  (#11, #12).

## Copy

Settled Chinese strings include: `选题`, `调整`, `换掉`, `换一批`, `上一批`,
`重试`, `检查连接`, `看一个句型`, `用这篇`, `已开始 · N 词`, `继续写`,
`未选题材`, `不读取你正在写的正文`, `练习 · scenario · 目标 N 词 · 0 词`,
`先写满 N 个词再获取反馈。还差 M 个。`, `题目`. English copy is not quoted in
#11; the prototype's UI copy is Chinese and does not settle production English.

## Not decided here

From #11: prompt text and token budget for generation; the journal stats window
(settled as 8 weeks by #9); the feedback report (#7); drill exercise design
(#10); the scenario editor and provider settings (#12); whether generated
titles are renameable after creation (the studio owns that, and #7 does not
specify it). This file does not reopen them.

Still unspecified or ambiguous:

- the exact failure and empty-batch copy beyond the shared #4 states; #4 says a
  0-topic batch is a neutral dead end with `重试 / 换一个`, while #11 only says a
  1–2 candidate batch renders as returned;
- the manual `练习` path without a topic (see
  [new-document-panel.md](new-document-panel.md));
- the generated title's rename-after-creation behaviour (#7 does not specify it
  either);
- the English copy for the topics surface;
- whether the basis line lists used-topic count and top-category names
  individually or only in an expanded detail; the prototype shows the fields,
  but the ticket does not settle the exact layout;
- the leave-cancel semantics versus #4's run model (open conflict).

## Coherence notes

- **Open conflict:** #4 says a run belongs to its document and leaving a surface
  never cancels it; #11 says leaving 选题 cancels an in-flight run. Reopen #4 to
  scope the rule to document-bound runs, or #11 to align.
- **Open conflict:** #11's "UI copy stays simplified Chinese" vs the
  profile-scoped `en` + `zh-CN` rule (#3, #4, #9, #12). Reopen #11 to scope the
  sentence to the prototype.
- **Open conflict:** #11's CEFR target examples (B1 150, A2 100) vs the
  #4/#7 table (B1 100, A2 80). Reopen #11.
- **Open conflict:** `targetWords` / `scenarioId` (#11) vs `wordTarget` /
  `scenario` (#4). Reopen #4, the schema owner, to name one set.
- **Example conflict:** #11's 佐藤 is 日本語 → English A2; #10's is 日本語 → 中文.
  Reopen #10.
- **Dependency:** the 8-week top-category window is confirmed on #9 and reused
  here; the page's 6-month/all ranges are inspection-only and never feed
  generation (#9, #11).
