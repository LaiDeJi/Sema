# New-document panel

Source: [#7](https://github.com/LaiDeJi/Sema/issues/7) (the panel and the
practice minimum) and [#11](https://github.com/LaiDeJi/Sema/issues/11) (topic-prefilled
handoff). Cross-references: #3 (profile level and scenarios), #4 (practice-minimum
gate and essay schema).

## Scope

The new-document panel creates a blank draft and sets its practice minimum. It is
the only creation path: `＋新文档` opens it, and `用这篇` on a topic candidate
opens the same panel already filled in. It does not generate topics or feedback;
those belong to [topics.md](topics.md) and
[feedback-studio.md](feedback-studio.md) (#7, #11).

## Entry points

- `新文档` in the studio docbar's `⋯` menu opens the panel (#7).
- The empty first-document state (`开始第一篇 · 新建文档 · 去选题`) is the
  post-onboarding landing (#3). The ticket does not distinguish `开始第一篇`
  from `新建文档`; both are creation entries and `去选题` leaves for the topics
  surface. Whether the two creation entries open the same panel is not stated.
- `用这篇` on a topic candidate opens the panel prefilled with that topic; it
  does not open a special creation path (#11).

## Fields

| Field       | Settled behaviour                                                                                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 标题        | Optional. Empty becomes `无标题` (#7). For a topic handoff, the candidate title is the default and the panel can change it (#11).                                                                                  |
| 类型        | `自由写作 \| 练习` (#7). `练习` shows the topic block; candidate generation and reroll belong to topics (#7, #11).                                                                                                 |
| 推荐字数    | `<level band> 推荐 · N` from the per-framework practice table below, or `自定义` with a stepper, range 20–2000. Unit is `词` for space-delimited scripts, `字` for Chinese/Japanese, and `자` for Korean (#7, #8). |
| Topic block | On a practice document, the prompt and why-line; filled by the topic handoff (#11).                                                                                                                                |

The fresh panel defaults to `自由写作`; a topic prefill sets `练习` itself. It
preselects the suggested practice minimum; `自定义` stays one tap away (#7).
The panel's visible dismiss action is not stated; #7's accessibility section
says Esc closes the new-document panel.

## Practice minimum

The minimum is per essay, stored with the document; it never changes the profile
level (#7). These are Sema practice suggestions, not official exam requirements;
the level framework only picks a starting point (#4, #7):

| Framework    | Practice minimum                    |
| ------------ | ----------------------------------- |
| CEFR A1–C2   | 30 / 50 / 100 / 150 / 220 / 300     |
| HSK 1–6, 7–9 | 20 / 40 / 60 / 80 / 120 / 200 / 400 |
| JLPT N5–N1   | 50 / 80 / 120 / 160 / 200           |
| TOPIK 1–6    | 40 / 80 / 120 / 200 / 300 / 500     |

`自定义` is a stepper constrained to 20–2000. The unit follows the target's
script class: space-delimited scripts count `词`, Chinese and Japanese count
`字`, and Korean counts `자` (#7, #8). `开始写作` opens a blank draft at that
minimum (#7). Below the minimum there is no request: the writing footer shows
`先写满 N 个词再获取反馈。还差 M 个。` and both of its workspace actions are
disabled — blocked, not failed; write mode has no empty inspector (#4, #7).

The amended practice table gives B1 100 and A2 50. #11's "B1 150 / A2 100" line
was a mis-citation of this table and is corrected here (#4, #7, #11).

## Topic handoff

`用这篇` opens the panel already filled in: title (editable), the level's
suggested practice minimum (editable, 20–2000, `词` for space-delimited scripts,
`字` for Chinese/Japanese, `자` for Korean), and the topic block (prompt + why).
`开始写作` writes one practice document and opens the studio. Title, prompt, why,
scenario, focus, and generated-at are document metadata, never TipTap body: the
body starts empty, and neither the word count nor feedback can see the prompt.
The candidate title is the document's default title; the panel can change it.
One candidate maps to one document — a started row shows
`已开始 · N 词` and `继续写`, which opens that document, and choosing the same
topic again opens the existing document rather than duplicating it (#11).

The create call is idempotent: `documents:openOrCreateFromTopic` returns the
existing document for the same `topic.key` (#11).

## Own-topic mode (2026-12-21)

Topics' `自拟题目` opens this same panel locked to `练习` with one extra
field: the topic prompt (required, ≤1200 chars). Title stays optional and
the practice minimum prefills from the profile goal level's recommendation.
`开始写作` calls `documents:createFromOwnTopic`: main assigns the `own-…`
topic key, stores the prompt as the fixed `meta.topic` (empty why-line), and
lands in Writing. The manual `练习`-without-a-topic block is unchanged — an
own topic is a topic by creation. See [model-text.md](model-text.md).

## Studio after creation

- Docbar: `练习 / title / 练习`; kicker: `练习 · scenario · 最低 N 词`. The
  live count lives in the fixed studio footer, so it stays visible while the
  prose scrolls (#11).
- The prompt and why sit in a collapsible `题目` block above the writing
  surface. The brief is expanded on creation and collapsed when reopening a
  started document (#11).
- The writing footer starts blocked with `先写满 N 个词再获取反馈。还差 M 个。`;
  its `检查错误` and `生成目标水平示范` actions stay disabled until the practice
  minimum — blocked, not failed. Write mode has no empty inspector (#7, #11).
- No rewrite, no starter insertion; the example opening on a candidate never
  enters the document and is never auto-inserted (#11). Feedback remains #7
  ([feedback-studio.md](feedback-studio.md)).

## States

- **Fresh panel.** Title empty → `无标题`; type defaults to `自由写作`; target
  defaults to the suggested value, with `自定义` one tap away. A topic prefill
  sets the type to `练习` itself (#7).
- **Practice with a topic.** The topic block shows the prompt + why; the
  suggested practice minimum is editable; `开始写作` creates one practice document.
- **Practice without a topic.** Not specified. #7 says `练习` shows the topic
  block and that candidate generation/reroll belong to #11; #11 only defines the
  `用这篇` handoff. Whether the panel links to 选题, shows an empty topic block,
  or disables `练习` until a topic exists is an open detail. See Not decided
  here.
- **Already started.** A candidate with an existing document shows
  `已开始 · N 词` / `继续写` and opens that document; it is not created again
  (#11).
- **In-progress.** Blank draft at the practice minimum, no marks, no request;
  the minimum gate applies (#4, #7).

## Data and IPC implications

- Document metadata (practice): `kind: practice`, `scenarioId`, `targetWords`,
  `unit`, and a `topic` block (`key`, `title`, `prompt`, `whyL1`,
  `focusCategory?`, `starter?`, `generatedAt`) (#11). The prompt is metadata,
  not content. The derived index can query by topic key; one
  (profile, `topic.key`) pair is one document.
- The essay file's `meta` uses the same canonical fields:
  `{ kind, scenarioId, targetWords, timestamps }`; practice documents also
  carry `unit` (#4, #11).
- Free-writing creation has no named IPC channel in #7; topic creation uses
  `documents:openOrCreateFromTopic` (#11). The exact create/open call for a
  free document is not stated.
- Dedupe reads practice documents' `topic.key`; there is no `topics/` file and
  no topic journal. A batch cache, if added later, is rebuildable and never the
  only copy (#11).
- No renderer file I/O; main owns creation and the metadata write (#1, #11).

## Copy

Settled Chinese strings: `新文档`, `标题`, `无标题`, `类型`, `自由写作`,
`练习`, `推荐字数`, `<level band> 推荐 · N`, `自定义`, `20–2000`,
`开始写作`, `题目`, `最低 N 词`, `0 词`, `已开始 · N 词`, `继续写`,
`先写满 N 个词再获取反馈。还差 M 个。` (#7, #11). English copy is written during
implementation; `en` is the fallback language.

## Not decided here

- The manual `练习` path without a topic (above): the panel's topic block
  behaviour, and whether `练习` requires a topic before `开始写作`.
- Whether `开始第一篇` and `新建文档` are the same entry, and their exact
  placement in the empty state.
- The panel's visible dismiss action and its focus/return behaviour. Settled:
  the panel is a modal dialog with initial focus on the title field, a Tab
  trap, a focus return to its opener on close, and an inert background; Esc,
  the backdrop, and the visible dismiss action all close it while creation is
  not in flight (#7).
- Document title renaming after creation; #11 leaves generated-title renaming
  to the studio, and #7 does not specify it.
- The exact free-document create IPC channel.

## Coherence notes

- **Resolved at assembly:** the word-target table is B1 100 / A2 80; #11's
  higher examples were a mis-citation (#7, #11).
- **Amended 2026-11-25:** the table is now Sema practice minimums, with B1 100
  and A2 50; see [Amendments after assembly](README.md#amendments-after-assembly).
- **Resolved at assembly:** `targetWords` and `scenarioId` are the canonical
  document fields (#4, #11).
- **Settled after assembly:** the fresh panel defaults to `自由写作`, preselects
  the suggested practice minimum, and keeps `自定义` one tap away; a topic
  prefill sets `练习` (#7).
- **Gap:** manual `练习` without a topic. #7 defers candidate generation to #11,
  and #11 only defines the prefilled handoff; the panel's empty-topic state is
  not settled.
- **Additive:** #11's handoff reuses this panel rather than introducing a
  second creation path, so the practice-minimum gate and the blank-body rule stay
  identical for free and practice documents.
