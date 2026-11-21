# New-document panel

Source: [#7](https://github.com/LaiDeJi/Sema/issues/7) (the panel and the word
target) and [#11](https://github.com/LaiDeJi/Sema/issues/11) (topic-prefilled
handoff). Cross-references: #3 (profile level and scenarios), #4 (word-target
gate and essay schema).

## Scope

The new-document panel creates a blank draft and sets its word target. It is
the only creation path: `＋新文档` opens it, and `用这篇` on a topic candidate
opens the same panel already filled in. It does not generate topics or feedback;
those belong to [topics.md](topics.md) and
[feedback-studio.md](feedback-studio.md) (#7, #11).

## Entry points

- `＋新文档` in the studio docbar opens the panel (#7).
- The empty first-document state (`开始第一篇 · 新建文档 · 去选题`) is the
  post-onboarding landing (#3). The ticket does not distinguish `开始第一篇`
  from `新建文档`; both are creation entries and `去选题` leaves for the topics
  surface. Whether the two creation entries open the same panel is not stated.
- `用这篇` on a topic candidate opens the panel prefilled with that topic; it
  does not open a special creation path (#11).

## Fields

| Field       | Settled behaviour                                                                                                                                                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 标题        | Optional. Empty becomes `无标题` (#7). For a topic handoff, the candidate title is the default and the panel can change it (#11).                                                                                                  |
| 类型        | `自由写作                                                                                                                                                                                                                          | 练习`(#7).`练习` shows the topic block; candidate generation and reroll belong to topics (#7, #11). |
| 字数目标    | `建议 N · <level band>` from the per-framework table below, or `自定义` with a stepper, range 50–2000. Unit is `词` for Latin-script targets and `字` for CJK (#7; #4 says words for Latin-script targets and characters for CJK). |
| Topic block | On a practice document, the prompt and why-line; filled by the topic handoff (#11).                                                                                                                                                |

The panel's default type and whether the suggested target or `自定义` is
preselected are not stated in #7. The panel's visible dismiss action is not
stated either; #7's accessibility section says Esc closes the new-document
panel.

## Word target

The target is per essay, stored with the document; it never changes the profile
level (#7). The recommendation comes from the profile's framework (#4, #7):

| Framework    | Values                                 |
| ------------ | -------------------------------------- |
| CEFR A1–C2   | 60 / 80 / 100 / 150 / 200 / 250        |
| HSK 1–6, 7–9 | 50 / 100 / 150 / 200 / 250 / 300 / 350 |
| JLPT N5–N1   | 80 / 120 / 160 / 200 / 250             |
| TOPIK 1–6    | 100 / 150 / 200 / 250 / 300 / 350      |

`自定义` is a stepper constrained to 50–2000. `开始写作` opens a blank draft at
that target (#7). Below the target there is no request: the inspector shows
`先写满 N 个词再获取反馈。还差 M 个。` and `获取反馈` is disabled — blocked, not
failed (#4, #7).

**Open conflict.** #11's examples say "B1 150 词, A2 100" while the table in
#4/#7 gives B1 100 and A2 80. The table is the repeated, per-framework source;
#11's examples are inconsistent. Reopen #11 to correct them; do not treat the
examples as normative.

## Topic handoff

`用这篇` opens the panel already filled in: title (editable), the level's
suggested target (editable, 50–2000, `词` or `字`), and the topic block (prompt

- why). `开始写作` writes one practice document and opens the studio. Title,
  prompt, why, scenario, focus, and generated-at are document metadata, never
  TipTap body: the body starts empty, and neither the word count nor feedback can
  see the prompt. The candidate title is the document's default title; the panel
  can change it. One candidate maps to one document — a started row shows
  `已开始 · N 词` and `继续写`, which opens that document, and choosing the same
  topic again opens the existing document rather than duplicating it (#11).

The create call is idempotent: `documents:openOrCreateFromTopic` returns the
existing document for the same `topic.key` (#11).

## Studio after creation

- Docbar: `练习 / title / 练习`; kicker:
  `练习 · scenario · 目标 N 词 · 0 词` (#11).
- The prompt and why sit in a collapsible `题目` block above the writing
  surface. The brief is expanded on creation and collapsed when reopening a
  started document (#11).
- The inspector starts blocked with `先写满 N 个词再获取反馈。还差 M 个。`;
  `获取反馈` stays disabled until the target — blocked, not failed (#11).
- No rewrite, no starter insertion; the model sentence on a candidate never
  enters the document and is never auto-inserted (#11). Feedback remains #7
  ([feedback-studio.md](feedback-studio.md)).

## States

- **Fresh panel.** Title empty → `无标题`; type `自由写作` or `练习`; target
  suggested or custom.
- **Practice with a topic.** The topic block shows the prompt + why; the
  suggested target is editable; `开始写作` creates one practice document.
- **Practice without a topic.** Not specified. #7 says `练习` shows the topic
  block and that candidate generation/reroll belong to #11; #11 only defines the
  `用这篇` handoff. Whether the panel links to 选题, shows an empty topic block,
  or disables `练习` until a topic exists is an open detail. See Not decided
  here.
- **Already started.** A candidate with an existing document shows
  `已开始 · N 词` / `继续写` and opens that document; it is not created again
  (#11).
- **In-progress.** Blank draft at the target, no marks, no request; the target
  gate applies (#4, #7).

## Data and IPC implications

- Document metadata (practice): `kind: practice`, `scenarioId`, `targetWords`,
  `unit`, and a `topic` block (`key`, `title`, `prompt`, `whyL1`,
  `focusCategory?`, `starter?`, `generatedAt`) (#11). The prompt is metadata,
  not content. The derived index can query by topic key; one
  (profile, `topic.key`) pair is one document.
- #4's essay file uses `meta: { kind, scenario, wordTarget, timestamps }`;
  #11 uses `scenarioId` / `targetWords` / `unit`. **Open conflict:** the
  target/scenario field names differ (`wordTarget` vs `targetWords`,
  `scenario` vs `scenarioId`). Reopen #4 (schema owner) to reconcile them; see
  [README.md](README.md#open-cross-check-items).
- Free-writing creation has no named IPC channel in #7; topic creation uses
  `documents:openOrCreateFromTopic` (#11). The exact create/open call for a
  free document is not stated.
- Dedupe reads practice documents' `topic.key`; there is no `topics/` file and
  no topic journal. A batch cache, if added later, is rebuildable and never the
  only copy (#11).
- No renderer file I/O; main owns creation and the metadata write (#1, #11).

## Copy

Settled Chinese strings: `新文档`, `标题`, `无标题`, `类型`, `自由写作`,
`练习`, `字数目标`, `建议 N · <level band>`, `自定义`, `50–2000`,
`开始写作`, `题目`, `目标 N 词`, `0 词`, `已开始 · N 词`, `继续写`,
`先写满 N 个词再获取反馈。还差 M 个。` (#7, #11). English copy is not quoted
for this surface.

## Not decided here

- The manual `练习` path without a topic (above): the panel's topic block
  behaviour, and whether `练习` requires a topic before `开始写作`.
- Whether `开始第一篇` and `新建文档` are the same entry, and their exact
  placement in the empty state.
- The default type and the default target mode (suggested vs `自定义`).
- The panel's visible dismiss action and its focus/return behaviour; only Esc
  is stated (#7).
- Document title renaming after creation; #11 leaves generated-title renaming
  to the studio, and #7 does not specify it.
- The target unit for scripts outside Latin and CJK (the policy names only
  those two units) (#4, #7).
- The exact free-document create IPC channel and the document schema field
  names, pending the #4/#11 conflict.
- English copy for the panel and its states.

## Coherence notes

- **Open conflict:** #11's CEFR examples (B1 150, A2 100) vs the #4/#7 table
  (B1 100, A2 80). Reopen #11.
- **Open conflict:** `wordTarget` / `scenario` (#4) vs `targetWords` /
  `scenarioId` (#11). Reopen #4, the essay-file schema owner, to name one set.
- **Gap:** manual `练习` without a topic. #7 defers candidate generation to #11,
  and #11 only defines the prefilled handoff; the panel's empty-topic state is
  not settled.
- **Additive:** #11's handoff reuses this panel rather than introducing a
  second creation path, so the word-target gate and the blank-body rule stay
  identical for free and practice documents.
