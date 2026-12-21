# Topics

Source: [#11](https://github.com/LaiDeJi/Sema/issues/11), including its
"settled with the user" comment. Cross-references: #4 (call states), #7
(new-document panel), #9 (8-week top-category read), #10 (drills versus
topics), #44 (previous-batch undo removal).

## Scope

选题 generates fresh practice prompts from the profile and the journal's top
categories. It does not reuse the user's sentences — that is drill mode — and
it does not bypass document creation: a chosen topic prefills the existing
new-document panel (#11, #10).

## Generation is explicit; the latest batch is durable

Opening 选题 never calls the model. With no saved batch the page shows one
explicit `生成` / `Generate` action; with a saved batch it shows that batch and
`重新生成` / `Regenerate`. A run settles three candidates at once (status only,
no partial cards, per #4). The generator infers the target language, L1, written
variety, level band and its target length, the profile's scenarios, the
journal's top three categories (the same counts the journal page shows), topics
already used by practice documents, and, on a reroll, the prompts currently on
screen (#11).

The only input is one optional refinement behind `调整`: a scenario pin **or**
one free-text request, not both. On an empty surface, applying the refinement
arms the explicit Generate action rather than starting a request. A second knob
fights the first — a request already carries its form (`写一封邮件，说明延期`), and a
pinned scenario already fixes it (#11). The basis line is always visible and
expands to name every inferred input, including the written variety when the
language has a curated list, and `不读取你正在写的正文` (#11).

The latest visible batch is saved per profile at
`profiles/<id>/topics/last-batch.json`, even when no topic was chosen. It is one
atomic cache, not an archive. A restart shows that exact batch and starts no
request. If the atomic write fails, the batch stays usable for the session and
the page says it is session-only. Changing the profile's level, written variety,
or scenarios clears the saved batch after a confirmation that names the loss;
writing and practice documents are untouched. Selecting the already-effective
default variety is not a change. UI language, profile name, and the model
connection never clear it. A settings change during a live topic run does not
abort the run: it finishes on its original snapshot, and the batch is
invalidated/refreshed after the settle or on the next surface read (#11).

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

Each row carries: scenario, one focus category with its journal count,
suggested practice minimum, the target-language title and prompt, one L1
why-line, and a required read-only example opening with an L1 gloss behind
`看一个开头示例` /
`See an example opening`. Decorative 01/02/03 ordinals are gone: scenario,
focus, and target remain the row identity. The sentence shows how the learner
could begin this specific topic, at their level and in the selected written
variety. It never enters the document, is never auto-inserted, and is not shown
in the studio. In
the default batch the three rows take three different scenarios and the top
three journal categories in frequency order (one per row); a pinned scenario
still spreads across categories where the scenario permits it. Candidates are
shown in the order returned and never re-sorted. A batch that comes back with
one or two candidates renders as returned; it is never padded with duplicates.
A 0-topic batch is the #4 neutral dead end with `重试` / `换一个` (#4, #11).

## Reroll: both, and a live run never destroys the old batch

- `换掉` replaces one row in place, same scenario and focus, with the other two
  untouched (#11). Main applies the merge and saves the resulting visible
  batch.
- `重新生成` / `Regenerate` replaces all three: generation uses a full-surface
  loading state, so the old batch stays visible but dimmed and non-interactive
  under the status card until the new one settles; `取消` is the only surface
  action and restores the batch unchanged (#11).
- Regenerate is one-way after settle: the settled new batch replaces the old
  one with no confirm dialog and no previous-batch undo. `取消` during the live
  run remains the only way back. There is no session-only undo target, and
  nothing about a replaced batch survives a restart
  ([ADR-0007](../adr/0007-regenerate-is-one-way.md), #44).
- Failures keep the current batch usable, name the reason only (raw provider
  text stays in the local log), and offer `重试` / `检查连接`; no partial cards
  (#4, #11).
- A live run is app-lifetime: leaving 选题, switching profiles, or changing
  settings does not cancel it; only its explicit run-id gated `取消` or app quit
  stops it, and the state is restored on return (#4, #11). Cancelling the first
  generation (no batch yet) leaves `已取消` with `重试` in place of the batch, so
  the surface never dead-ends and never re-fires the cancelled request on its
  own. A run that settles off-surface produces one polite completion notice with
  a `查看选题` / `View Topics` action back to the batch, never a global task
  center; explicit cancellation is silent. Settled batches are durable; runs
  are not resumed (#11).

## Freshness

A chosen topic is stored on its practice document under a stable topic key; the
generator receives every used key for the profile and excludes them. The
current batch and the same-session reroll also exclude their visible prompts;
after a restart main resolves those prompts from the persisted visible batch.
Generated-but-unused candidates survive in the single latest-batch file.
There is still no topic archive and no "save for later" shelf. The document is
the durable object for a chosen topic; the cache is only the latest visible
surface (#11).

## Handoff: the topic prefills the new-document panel

`用这篇` does not open a special creation path. It opens #7's new-document panel
already filled in: title (editable), Sema's suggested practice minimum (editable
20–2000, `词` for Latin-script targets, `字` for Chinese/Japanese, `자` for
Korean), and the topic block
(prompt + why). `开始写作` writes one practice document and opens the studio
(#11).

Title, prompt, why, scenario, focus, and generated-at are document metadata,
never TipTap body: the body starts empty, and neither the word count nor
feedback can see the prompt. The candidate title is the document's default
title; the panel can change it. One candidate maps to one document — a started
row shows `已开始 · N 词` and `继续写`, which opens that document, and choosing
the same topic again opens the existing document rather than duplicating it
(#11).

The suggested practice minimum is editable at handoff; this was an open
question and is settled as drafted (#11). `documents:openOrCreateFromTopic` is
idempotent for the same `topic.key` (#11).

## Model text and own topics (2026-12-21)

Every candidate also carries a `范文` / Model text action. With a started
practice document it opens that document on the studio's fourth tab; without
one it opens the studio draft-less on that tab with the candidate snapshot
and creates nothing — the tab's `用这篇` then runs the ordinary panel
handoff. The durable model itself is specified in
[model-text.md](model-text.md) and
[ADR-0011](../adr/0011-model-text-fourth-studio-tab.md); there is no reading
surface under Topics.

`自拟题目` / Start with my own topic opens the new-document panel in
own-topic mode (title optional, prompt required, practice minimum prefilled
from the goal level): creation writes one practice document carrying the
custom topic and lands in Writing. The custom topic is fixed once created;
only its model text regenerates.

## Studio after handoff

- Docbar: `练习 / title / 练习`; kicker:
  `练习 · scenario · 最低 N 词 · 0 词` (#11). The bar carries identity, the
  workspace switch, the version control, and `⋯`; the workspace's action lives
  in the workspace itself.
- The prompt and why sit in a collapsible `题目` block above the writing
  surface; the brief is expanded on creation and collapsed when reopening a
  started document (#11).
- The writing footer starts blocked with `先写满 N 个词再获取反馈。还差 M 个。` and
  both of its actions stay disabled until the practice minimum — blocked, not
  failed; write mode has no empty inspector (#7, #11).
- No rewrite, no starter insertion; feedback remains #7
  ([feedback-studio.md](feedback-studio.md)).

## States and language

The prototype's scene switcher covers default, first-run/empty journal, first
generation, batch reroll with the old batch retained during the run, single-row
reroll, failure with retry, adjustment, a free-text request (the authored 京都旅行
example), the handoff panel, the empty and
in-progress studio, the practice-minimum gate, a return to a started batch, and two
non-English pairings (佐藤, 日本語 → English A2; Ana, English → 简体中文 HSK 3)
to prove prompts stay in the target language and why-lines in L1 (#11).

Chrome is profile-scoped `en` + `zh-CN` with English fallback (#3, #4, #9,
#12); the prototype's Chinese UI copy is prototype-only and does not override
the rule. The content split is: titles, prompts, and the example opening in the
target language and selected written variety; why-lines in L1; scenario labels
and chrome from the UI language; generated content never an i18n key (#11).

The table settled at assembly gives B1 100 and A2 80; #11's earlier
"B1 150 / A2 100" examples were a mis-citation of that table and are corrected
here (#4, #7, #11). The 2026-11-25 amendment makes A2 50 and calls the value a
practice minimum; see [Amendments after assembly](README.md#amendments-after-assembly).

## Rejected for v1

One candidate at a time or a carousel (hides the choice, adds navigation); a
2×2/4–6 grid or an endless feed (comparison collapses, text gets crammed); a
pre-generation form for type/difficulty/length/focus (duplicates the profile
and turns topics into drills); streaming half-written cards (#4); reroll-all
only (loses two good rows) or reroll-one only (three clicks to refresh a
batch); a topic-only creation dialog that bypasses the new-document panel;
putting the prompt into the TipTap body; auto-inserting the example opening;
a topic archive or batch history beyond the latest visible batch; auto-running
on entry instead of an explicit Generate action; letting the user hand-pick the
focus category (that is drill territory) (#11).

## Contract implications

- `packages/shared` gains Zod schemas: `TopicCandidate` (`key`, `title`,
  `prompt`, `scenarioId` or `scenarioLabel`, `focusCategory?`, `whyL1`,
  required `starter: { text, glossL1 }`, `targetWords`, `unit`), `TopicBatch`
  (`id`, `createdAt`, `basis` with level, languages, resolved `targetVariety?`,
  scenarios, top categories and used-topic count, `candidates` 1–3), and
  `TopicGenerateRequest` (`profileId`, `count: 1 | 3`, optional `scenarioId`
  **or** `request`, `replaceIndex` for a single row, `excludeCurrentKeys`,
  `excludeTopicKeys`). Main builds the prompt from the profile and journal; the
  renderer sends only ids, options, the replacement row, and the current batch
  keys, never profile data or stats (#11).
- IPC: `topics:generate` (invoke) with progress and cancel following #4's
  rules; one settle, status only. Reroll-one is the same call with `count: 1`,
  `replaceIndex`, and a pinned scenario/focus slot; reroll-all is `count: 3` and
  replaces the visible batch one-way after settle. `topics:surface` returns the
  durable visible batch; there is no previous-batch field or undo channel
  (#44). A used-topic create is idempotent:
  `documents:openOrCreateFromTopic` returns the existing document for the same
  `topic.key` (#11).
- Document metadata: `kind: practice`, `scenarioId`, `targetWords`, `unit`, and
  a `topic` block (`key`, `title`, `prompt`, `whyL1`, `focusCategory?`,
  `starter?`, `generatedAt`). The prompt is metadata, not content. `starter`
  stays optional in stored metadata so older documents parse, but every new
  candidate includes one. The derived index can query by topic key; one
  (profile, `topic.key`) pair is one document (#4, #11).
- The latest visible batch lives at `profiles/<id>/topics/last-batch.json`,
  written atomically. Dedupe still reads practice documents' `topic.key`; the
  cache is never the durable record of a chosen topic, and there is no
  append-only topic journal (#11).
- Journal input is the same top-N read the journal page uses — the 8-week
  canonical window — with category names + counts only, never the user's
  sentences (#9, #11).
- Level and practice minimum reuse the per-framework table from #4/#7 (B1 100
  词, A2 50, HSK 3 60 字); the topic carries the suggested practice minimum, and
  the document stores the final one. i18n keys cover the surface, states, and
  panel; generated prompts and why-lines are content, and scenario labels come
  from settings, so no language taxonomy is hard-coded (#11, #12).

## Copy

Settled Chinese strings include: `选题`, `调整`, `生成`, `重新生成`, `换掉`,
`重试`, `检查连接`, `看一个开头示例`, `用这篇`, `已开始 · N 词`,
`继续写`, `未选题材`, `不读取你正在写的正文`, `练习 · scenario · 最低 N 词 · 0 词`,
`先写满 N 个词再获取反馈。还差 M 个。`, `题目`, `正在保存题目…`. English uses
`Generate`, `Regenerate`, `See an example opening`, and `Saving topics…`; `en`
is the fallback language. A failed cache write adds
`这批题目只在本次会话中；保存到下次失败。` / `This batch is only in this
session. Saving it for next time failed.`

## Not decided here

From #11: prompt text and token budget for generation; the journal stats window
(settled as 8 weeks by #9); the feedback report (#7); drill exercise design
(#10); the scenario editor and provider settings (#12); whether generated
titles are renameable after creation (the studio owns that, and #7 does not
specify it). This file does not reopen them.

Still unspecified or ambiguous:

- the manual `练习` path without a topic (see
  [new-document-panel.md](new-document-panel.md));
- the generated title's rename-after-creation behaviour (#7 does not specify it
  either);
- whether the basis line lists used-topic count and top-category names
  individually or only in an expanded detail; the prototype shows the fields,
  but the ticket does not settle the exact layout.

## Coherence notes

- **Resolved at assembly:** the latest settled batch is durable; the run frame
  is shared with feedback and other model-generated actions (#4, #11).
- **Amendment (2026-11-24):** entry is explicit, the latest visible batch
  survives restart, and level/variety/scenario changes clear the saved batch
  after confirmation. The required example opening replaces the old optional
  model sentence.
- **Amendment (2026-12-05):** the previous-batch `上一批` undo is removed;
  Regenerate is one-way after settle, and `取消` during the live run is the only
  way back. See [ADR-0007](../adr/0007-regenerate-is-one-way.md) and #44.
- **Resolved at assembly:** chrome is profile-scoped `en` + `zh-CN`; the
  prototype's Chinese copy is not a production rule (#3, #4, #9, #11, #12).
- **Resolved at assembly:** the word-target table is B1 100 / A2 80; #11's
  higher examples were a mis-citation (#7, #11).
- **Amended 2026-11-25:** the table is now Sema practice minimums, with B1 100
  and A2 50; see [Amendments after assembly](README.md#amendments-after-assembly).
- **Resolved at assembly:** `targetWords` and `scenarioId` are canonical (#4,
  #11).
- **Demo variants:** 佐藤 is 日本語 → English A2 here and 日本語 → 中文 in the
  drill prototype; both are deliberate (#9, #10, #11).
- **Dependency:** the 8-week top-category window is confirmed on #9 and reused
  here; the page's 6-month/all ranges are inspection-only and never feed
  generation (#9, #11).
- **Amendment (2026-11-28):** generation and reroll now use a full-surface
  loading state over the dimmed batch; a run survives navigation, profile
  switches, and settings changes, stopping only at its run-id gated `取消` or
  app quit. Settings changes invalidate the saved batch after settle or on the
  next read; an off-surface settle gets one completion notice whose `View Topics`
  action returns to the batch, and explicit cancellation stays silent.
  Decorative 01/02/03 ordinals are removed; scenario, focus, and target identify
  each row.
