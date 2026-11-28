# Drill mode

Source: [#10](https://github.com/LaiDeJi/Sema/issues/10), including the
"settled with the user" comment and the follow-up that added practice history
and the 3/6/12 choice. Cross-references: #4 (call states), #9 (journal source,
exclusions, practice marks), #12 (settings).

## Scope

专项练习 turns the user's real past sentences into rewrite exercises. The
journal is the only source; the model writes the instruction and judges the
answer, but never the sentence under practice. Drills write a local session
record and never modify a document or append to the journal. Practice history
is a view under 专项练习, not a sixth rail item (#10).

## Source and set builder

- Every exercise is one journal event reduced to one target span. The set
  builder normalises and dedupes: one exercise per sentence, one per category +
  quote; it prefers sentences without an earlier attempt, then takes up to the
  chosen round length. Fewer distinct sentences means a shorter round
  (佐藤 has three; 林 has seven). No due dates, intervals, or scheduling — that
  is out of v1 (#10).
- Excluded journal events (`exclusion` in #9) do not participate in drill
  building. The range screen says
  `计入练习的 40 条（已排除的 2 条不参与）` when applicable (#9).
- Categories come from the journal, never a hard-coded taxonomy (#10).

## Three scopes, one start screen

- `常错优先` takes the journal's three most frequent categories from the
  8-week canonical window, then fills from the rest (#9, #10).
- `全部错题` sorts by recency (#10).
- `自己挑` is a strict category filter; `练这一类` in a journal row
  preselects it (#10).
- From the journal header, `开始专项练习` opens the same range screen with
  `常错优先` (#10).

The range screen states the count, the dedupe rule, and that practice records
are local and never modify the document or the journal. It offers the round
length **3 / 6 / 12**, default 6, always capped by distinct sentences. The
choice drives the start button, the prep copy, and the progress pips. A
`练习记录` link with a count opens the history view (#10 follow-up).

Starting runs one generation call. While it runs only `已准备 n / N` is
reported, and the only exit is its run-id gated cancel, which returns to the
range. Generation is an app-lifetime run: leaving drills or switching profiles
does not stop it, and the round is restored on return (#4, #10). A failed
generation has no round and no record; retry keeps the range (#10).

## The exercise

The user's real sentence is the centre (#10):

- A quiet source line: category · date · document · `见过 n 次`.
- The sentence at prose size with exactly one red target span.
- The instruction `只改加下划线的这一处；句子里其他地方先不动。` — other
  errors in the sentence are explicitly out of scope for the exercise and for
  judging.
- The instruction is LLM-written in the profile's L1.
- The input is prefilled with the original sentence, so the task is editing a
  rewrite, not retyping from memory.
- The L1 explanation from the original feedback sits behind `当时的解释`: it is
  opt-in because it often names the fix, and once opened it stays open through
  assessment; the original sentence stays above it.
- The reference fix is deliberately not shown until after a judgment or a skip.

## Judging

One model call per answer, and the UI says so (#10):

- **Pending** locks the answer, shows a count/hairline and cancel. A judge live
  in main survives navigation: returning reattaches to the same run, restores
  the verdict when it settles, and keeps its `取消` available (#4, #10).
- **Assessed** has three verdicts — `改对了` / `还差一点` / `意思变了` — a note
  in L1, the journal's suggested fix as `当时的建议` (not a required string;
  `不必一字不差`), and no score.
- The stated criteria are meaning preserved + the underlined span fixed; other
  issues in the sentence do not count.
- A failed call keeps the answer and offers retry or skip; skipping records a
  skip and reveals the explanation + reference.
- Submitting the unchanged sentence is caught locally and never sent — there is
  nothing for the model to judge.
- Retrying after `还差一点` keeps the explanation and reference visible; the
  last judgment per exercise is what the record and summary show.
- No accept/apply, and no rewrite ever reaches a document.

## Flow

- A sticky session bar (`scope · 第 n 题 / 共 N 题 · 结束本轮`) and progress pips
  for the chosen length: black solved, red partial/off-target, hatched skipped,
  grey current, hairline future (#10).
- `结束本轮` is the only explicit finish. It keeps only judged/skipped
  exercises and opens the summary with `已记录 X 题`; there is no confirmation
  because nothing already recorded is lost (#10). Navigation is not a finish:
  main keeps the exercises, attempts, and any in-flight judge until this action
  or app quit (#4, #10).
- No timer, no streak, no percentage (#10).

## Where results land

One session record per round: `profiles/<id>/drills/<sessionId>.json`, atomic,
written only when `结束本轮` finishes — scope, `sourceEventIds`, the sentence at
filing time, instruction, final answer, verdict, hint use, timestamps (#10; #9
names `sourceEventIds` for the practice-mark join). Navigation writes no record
and changes no attempt. It never writes into a document (no auto-apply, no
save-to-document) and never appends to `journal/events.jsonl`, which stays the
append-only feedback record (#10).

The summary says the save in plain words
(`已存入本机练习记录 · N 条。文档和错题本都没有被改动`), then gives one divided
results band — `改对了` / `Fixed` is the sole primary figure; `还差一点`,
`意思变了`, and `跳过` stay secondary — a locally derived takeaway, hint use,
and expandable per-exercise details (original → answer → reference → judgment).
`再练一轮` reuses the same scope
and the chosen length; changing either goes through the range screen.
`回到错题本` leaves practice (#10).

Writing attempts into the journal was rejected — it would make category stats
count practice as errors and force a source change; a separate practice
document was rejected — it blurs drills and topics and clutters the library
(#10).

## Practice history (settled after the prototype review)

Practice history is in v1. It is its own view under 专项练习, reachable from the
range header (`练习记录`, with a count) and from the summary's `查看练习记录` —
not a section on the start screen. The list grows every round, newest first,
with no pagination in v1; the range screen has one job, and a separate view can
scroll, open a round, and keeps the five-item rail settled (#2, #10).

- Each row shows date, scope, chosen/actual length, the four verdict counts
  (solved, partial, off-target, skipped), and hint use, from
  `drills/<sessionId>.json` (#10).
- Empty state: `还没有练习记录。完成一轮练习后，这里会保留每一轮。` (#10).
- Opening a row shows that round's summary read-only: counts, takeaway,
  per-exercise details; no re-judge, no edit, no document write (#10).
- History shows `12 选 · 7 题` when the choice was capped, and an early-ended
  record shows `12 选 · 1 / 7 题` (#10).
- The range copy and summary link to it (#10).

The journal's `练过 n 次` marker is fed by these records' `sourceEventIds`
(rounds, not attempts) (#9, #10). The base exercise copy still says `已准备
n / N`, not a fixed 6, after the 3/6/12 amendment.

Leaving mid-round no longer ends or saves it: main keeps the exercises,
attempts, and any in-flight judge; returning restores the verdict and lets the
user cancel the judge. `结束本轮` is the only explicit finish: judged and
skipped exercises are then saved with no confirmation, and the round appears in
history as an early-ended record (#4, #10).

## Language

Chrome follows the profile UI language; instructions, original explanations,
and judge notes follow the profile's L1. The second profile demonstrates it:
佐藤 is 日本語 → 中文 in this prototype, so the Chinese UI shows Japanese
instructions/explanations and Chinese target sentences. Categories come from
the journal, never a hard-coded taxonomy. CJK is not faux-italicised; the one
red hue is the error-marking family's red (#10).

The drill prototype's 佐藤 (日本語 → 中文) and #9/#11's 佐藤 (日本語 → English)
are both deliberate demo variants; the content/UI split is the same. Neither is
a policy difference (#9, #10, #11).

## Rejected for v1

Exact-string or client-side grading (real rewrites vary; the model judges
meaning + target, and the UI says so); showing the fix or expanding the
explanation by default (turns a rewrite into copying); a blank recall input
(adds typing noise, not language repair); multiple errors per exercise
(unfair, unclear target); journal events for drill attempts, or any write to a
document; a practice document per drill (blurs drills/topics); ephemeral
practice (loses the only progress evidence); SRS, streaks, and scores (out of
v1 and the wrong pressure); a second model call for a session note (the
takeaway is derived from verdicts); a side-panel verdict (the studio owns
two-pane; drills keep one reading line and scroll) (#10).

## Contract implications

1. Journal events must carry enough immutable context for a drill: the sentence
   at filing time and the target offsets within it, not only `issue.start/end`
   into the mutable document; the document title/date can be snapshotted for
   display (#10, #9).
2. New shared Zod types: `DrillScope`, `DrillExercise` (source event id,
   sentence/span, category, `instructionL1`; no `suggestedFix` in the
   instruction), `DrillJudgement` (`solved | partial | offTarget`, `noteL1`;
   skipped is a record status, not a model verdict), `DrillSession` /
   `DrillAttempt` (#10).
3. Typed IPC: start/scope → session + exercises; judge(session, exercise,
   answer) → verdict; skip; finish/abandon. The main process owns both LLM calls
   and the atomic write; the renderer only renders (#10).
4. Prompt requirements: instruction in L1 and no fix; one target span; judge
   only that span + meaning; output an L1 note; never a rewrite to apply (#10).
5. Data layout: add `profiles/<id>/drills/<sessionId>.json`; the index stays
   rebuildable; the journal's `source`/append-only rule does not change (#10).
6. i18n/a11y: UI en/zh-CN, L1 arbitrary; progressbar value, status
   announcements, focus, no colour-only state. Tests: scope dedupe, verdict
   enum, unchanged guard, the no-document-write invariant, and the prompt
   contract (#10).
7. The practice-history view reads the same session records; no second source
   is introduced (#10).

## Copy

Settled Chinese strings include: `常错优先`, `全部错题`, `自己挑`, `练习记录`,
`查看练习记录`, `3 / 6 / 12`, `第 n 题 / 共 N 题`, `结束本轮`, `已准备 n / N`,
`只改加下划线的这一处；句子里其他地方先不动。`, `当时的解释`, `当时的建议`,
`改对了`, `还差一点`, `意思变了`, `不必一字不差`, `已记录 X 题`,
`已存入本机练习记录 · N 条。文档和错题本都没有被改动`, `再练一轮`,
`回到错题本`, `12 选 · 7 题`, `12 选 · 1 / 7 题`,
`还没有练习记录。完成一轮练习后，这里会保留每一轮。` English copy is written
during implementation; `en` is the fallback language.

## Not decided here

All items deferred by the original resolution were settled in the ticket's
review: practice history is in v1, the round length is 3/6/12, saving is
automatic, records keep the final judgment only, the hint is the original L1
explanation, the takeaway is locally derived, and `常错优先` uses the 8-week
window. No deferred item remains open.

Still unspecified on this surface:

- the exact local takeaway algorithm (it is derived from verdicts, no second
  model call);
- the exact judging timeout/cancel details; judging reuses #4's frame, but
  #10 does not restate the 45 s/120 s caps.

## Coherence notes

- **Superseded, not open:** #9's "at most six" drill set is superseded by #10's
  3/6/12 choice. #10's later settle is normative.
- **Demo variants:** 佐藤 is 日本語 → 中文 here and 日本語 → English in #9/#11;
  both are deliberate (#9, #10, #11).
- **Resolved at assembly:** the one red is the error-marking family — feedback
  marks, drill target spans, call failures, progress pips (#4, #9, #10).
- **Settled after assembly:** history is newest-first with no pagination and a
  fixed empty-state line; `结束本轮` is the explicit finish; `再练一轮` keeps the
  scope and chosen length (#10).
- **Dependency:** the journal's `练过 n 次` marker depends on this surface's
  session records; the two tickets agree on `sourceEventIds` and "rounds, not
  attempts" (#9, #10).
- **Amendment (2026-11-28):** a live round and its in-flight judge survive
  navigation instead of being flushed into a record; returning restores the
  verdict and the judge's cancel action. Only `结束本轮` writes the round. The
  summary is one divided results band with `改对了` / `Fixed` primary, and
  generation/judging runs stop only at their run-id gated cancel or app quit.
