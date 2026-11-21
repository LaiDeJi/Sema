# Sema UI/UX specification

This directory is the destination artifact of the wayfinder map
[#1](https://github.com/LaiDeJi/Sema/issues/1). It consolidates the settled
resolutions of the closed decision tickets #2–#12 into one spec file per
surface. It records decisions; it does not make new ones. The assembly ticket
[#13](https://github.com/LaiDeJi/Sema/issues/13) stays open for review.

- Inline `(#N)` citations point to the GitHub issue whose resolution, settle
  comment, or follow-up comment states the claim.
- Where a later amendment settles an earlier conflict, only the amended form is
  normative; the outcome is recorded in the relevant file and in
  [Resolved during spec assembly](#resolved-during-spec-assembly).
- Questions the assembly did not settle remain listed as not decided in the
  surface files and under [Still open](#still-open).
- Ticket shorthand inside the issues ("ticket 03", "ticket 11") is offset from
  the GitHub numbers; this spec cites the GitHub numbers throughout.

No application code, `prototype/`, or `AGENTS.md` is changed by this spec. The
post-map contract work named in the tickets is carried forward as written.

## Files

| File                                             | Surface                                                                   | Source tickets                     |
| ------------------------------------------------ | ------------------------------------------------------------------------- | ---------------------------------- |
| [app-shell.md](app-shell.md)                     | One-window shell, left rail, profile foot card, page headers              | #2, with #3, #4, #9, #10, #12      |
| [onboarding-profiles.md](onboarding-profiles.md) | First run, add-profile, profile fields, provider gate, handoff            | #3, with #2, #4, #11, #12          |
| [llm-call-states.md](llm-call-states.md)         | Shared run, streaming, cancel, blocked, empty, failure, log policy        | #4, with #7, #9, #10, #11, #12     |
| [feedback-studio.md](feedback-studio.md)         | Writing surface, read-only review, marks, cards, queue, versions          | #7, with #4, #5, #9, #10, #11      |
| [new-document-panel.md](new-document-panel.md)   | New-document panel, word target, topic-prefilled creation                 | #7 and #11, with #3, #4            |
| [journal-stats.md](journal-stats.md)             | One ledger page, stats band, exclusions, practice marks, level suggestion | #9, with #2, #4, #7, #10, #11, #12 |
| [drill-mode.md](drill-mode.md)                   | Journal-sentence drills, 3/6/12 rounds, judging, practice history         | #10, with #4, #9, #12              |
| [topics.md](topics.md)                           | Auto-generated topic batch, reroll, freshness, handoff                    | #11, with #4, #7, #9, #10          |
| [settings.md](settings.md)                       | Profile preferences, app-level connection, advanced options, logs         | #12, with #2, #3, #4, #9           |
| [typography.md](typography.md)                   | Per-script prose stacks, metrics, spacing, quotes, RTL posture            | #6 and #8, with #3, #7, #9, #10    |

## Shared conventions

Every surface file assumes the following. A file repeats a convention only
where its own behaviour depends on it.

### Paper

Paper is the settled theme (`packages/app/src/renderer/src/styles.css`); dark
mode and themes B/C are out of scope (#1). Design tokens are used by name, not
by new hex values.

| Token                                          | Value                             | Use                             |
| ---------------------------------------------- | --------------------------------- | ------------------------------- |
| `--surface-desk`                               | `#f7f9f4`                         | window and desk ground          |
| `--surface-bar`                                | `#edf0e8`                         | rail, bars                      |
| `--surface-panel`                              | `#f1f3ee`                         | panels, report chrome           |
| `--surface-card`                               | `#fbfcf8`                         | cards                           |
| `--surface-foot`                               | `#edf0e9`                         | foot areas                      |
| `--surface-hover`                              | `rgba(32, 39, 44, 0.05)`          | soft hover ground               |
| `--line`                                       | `#d8dcd2`                         | hairlines and borders           |
| `--line-strong`                                | `#c4c9be`                         | stronger separators             |
| `--text-ink`                                   | `#20272c`                         | primary text, active navigation |
| `--text-2`                                     | `#4a5248`                         | secondary text                  |
| `--text-3`                                     | `#5f665d`                         | tertiary text and metadata      |
| `--accent` / `--accent-ink` / `--accent-hover` | `#20272c` / `#f6f8f2` / `#2b3540` | primary controls                |
| `--feedback`                                   | `#a63d30`                         | the one red                     |
| `--feedback-soft`                              | `#f3e5df`                         | active-mark wash                |
| `--feedback-line`                              | `#c08a80`                         | hairline marks                  |
| `--radius`                                     | `4px`                             | controls and cards              |

`--prose-size: 19px` and `--prose-leading: 1.85` are the pre-policy prose
tokens; [typography.md](typography.md) replaces them with per-script metrics
post-map (#8).

**The one red.** `--feedback` is the only red hue, with one meaning: the
error-marking family. It is used for feedback marks (#7, #9), drill target
spans (#10), call failures (#4), and the red partial/off-target progress pips
(#10). It is never a category hue, never success, never decoration, and there
is no green.

### Typography

Prose uses one stack and one metric set per target script; the table and rules
are in [typography.md](typography.md) (#8). Line-height is always unitless;
CJK is never faux-italicised (#9, #10). UI chrome stays on the Inter family.

### Language and i18n

- Chrome, state labels, and all controls are i18n keys, shipped `en` and
  `zh-CN`; the active profile's UI language selects them, and any other value
  falls back to English (#3, #4, #9, #12).
- Model content stays in the user's L1: categories, explanations, summaries,
  why-lines, instructions, and judge notes. Target-language prose is quoted as
  written. Chrome and content are never mixed (#3, #4, #9, #10, #11).
- Every untranslated UI selection shows the fallback hint
  `这个界面的翻译还没有完成，先显示英文。` (#3, #12).
- Prose `lang` and `dir` derive from the profile, never from a hard-coded
  document language (#6, #8).
- The exact `zh-CN` strings are settled where a ticket quotes them; English
  wording is settled only in #4 and #12. For the other surfaces the English
  strings still have to be written. That is a copy gap, not a new decision.

### Shared call states

The policy in [llm-call-states.md](llm-call-states.md) applies to the calls #4
enumerates: one user-initiated **run** over an immutable **snapshot**,
status-only streaming, a single settle, exactly one outcome (content, empty, or
cancelled), seven failure kinds with reasons only, manual retry, and no
automatic retries (#4). Runs are cancel-scoped by surface: a feedback run
persists across navigation, while topic generation cancels on leaving 选题
(#4, #11). A surface that adds an LLM call after #4 must say how it reuses the
frame; the journal's second-opinion call is still the open case.

### Vocabulary

Use these terms consistently:

- **run** — one user-initiated LLM invocation over an immutable snapshot.
- **snapshot** — the document text, profile language pair and level, and prompt
  inputs a run was started with. The connection is read at run start; a retry
  is a new run.
- **settle** — the one atomic end of a run: content, empty, or cancelled.
- **version** — one reviewed text and its own report, stored self-contained.
- **documentVersionId** — the id of a version snapshot; reports and journal
  events address the version through it.
- **report** — the issues, `summaryL1`, and level impression of one version.
- **issue** — one model-found problem with quote, span, free-form L1 category,
  suggested fix, and `explanationL1`.
- **mark** — the in-text rendering of an issue or of a drill target span.
- **card** — the inspector entry for one issue.
- **inspector** — the studio's right-hand feedback column.
- **docbar** — the studio's 54px document bar.
- **studio** — the writing and review surface.
- **journal event** — an append-only record in `journal/events.jsonl`; kinds
  are `issue`, `level`, and `exclusion` (#9).
- **impression** — one framework-qualified `estimatedLevel` recorded by a
  settled review.
- **drill round** — one generated set of exercises and its session record.
- **topic batch** — one generated set of up to three candidates; session-only.
- **connection** — the one app-level OpenAI-compatible endpoint record.
- **targetWords** / **scenarioId** — the canonical practice-document target
  and scenario fields.
- **L1** — the profile's first language; explanations, categories, summaries,
  why-lines, instructions, and judge notes are written in it.
- **target** — the profile's one practiced language; prose and quotes are in it.
- **UI language** — the profile's chrome language, shipped `en` + `zh-CN`.

### Product rules

These bind every surface (#1, `AGENTS.md`):

- No backend; the Electron main process is the backend.
- The renderer is unprivileged: no file I/O, keys, or direct LLM calls; typed
  IPC only.
- BYOK only; keys live in `safeStorage`, never in profile files or plaintext.
- Portable storage: one document file each, append-only journal events,
  rebuildable SQLite index, atomic writes.
- Never auto-apply a model rewrite; Copy is the only action on a fix.
- Explanations in the user's L1; no hard-coded English grammar taxonomy.
- Out of scope: sync, collaboration, SRS scheduling, offline/local models,
  telemetry, code signing, QR pairing/companion mode.

## Resolved during spec assembly

The assembly amendments on #2, #3, #4, #7, #9, #10, and #11 settle these
former conflicts. Each line is the normative outcome.

1. **`modelLabel` dropped.** The connection display is `name` + `modelId`;
   the record has no `modelLabel` (#3, #12).
2. **`credentialId` is origin-scoped.** A scheme/host/port change writes a new
   secret under a new id; same-origin key rotation keeps the id (#3, #12).
3. **One `level` event per settled review.** A zero-issue or unchanged settled
   review files one `level` event and no `issue` events (#4, #7, #9).
4. **One flat version model.** Versions are flat snapshots addressed by
   `documentVersionId`: id, documentId, reviewedAt, text, issues, summaryL1,
   estimatedLevel, wordCount. There is no `vid`, `ranAt`, or nested `report`
   (#4, #9).
5. **Cancel-on-leave is surface-scoped.** Feedback runs persist across
   navigation; topic generation cancels on leaving 选题 (#4, #11).
6. **Settings is the documented page-header exception.** Its preferences
   auto-save inline and the connection form owns its own `保存连接`; there is no
   page-level primary action (#2, #12).
7. **Profile-scoped `en` + `zh-CN` chrome stands.** #11's zh-only copy line is
   superseded; the prototype's Chinese copy is not a production rule (#3, #4,
   #9, #11, #12).
8. **The settled word-target table is B1 100 / A2 80.** #11's B1 150 / A2 100
   line was a mis-citation of the #4/#7 table (#7, #11).
9. **Both 佐藤 demo variants are deliberate.** 日本語 → 中文 in the drill
   prototype and 日本語 → English in journal/topics are intentional demo
   content, not a policy difference (#9, #10, #11).
10. **`profile:update` is the one partial-update channel.** Level apply/undo
    and the level-suggestion dismissal use it; there is no separate
    `profiles:updateLevel` (#9, #12).
11. **One red hue, one meaning: the error-marking family.** Feedback marks,
    drill target spans, call failures, and progress pips share it; it is never
    a category hue, success, or decoration (#4, #7, #9, #10).
12. **The suggested fix has no italics in any script.** Weight and ink alone
    (#7, #9, #10).
13. **`targetWords` + `scenarioId` are canonical.** The document schema uses
    them instead of `wordTarget` / `scenario` (#4, #11).

### Superseded text, not conflicts

- #2's onboarding placeholder ("single 480px column ... provider with key
  status", entered from 新建档案…) predates #3 and is explicitly deferred to
  #3. #3 keeps the pre-shell 480px column but settles two screens, connection
  first, and add-profile without provider UI.
- #9's drill set-builder sentence "at most six" predates #10's settled 3/6/12
  choice; #10's later settle is normative.
- #2's "the document bar carries only document identity and studio actions" sets
  the baseline; #7 adds the review version control and #4 adds the read-only
  pill. Later studio states do not change the bar's role.
- #3's "only a bad scheme/path or a missing key stop save" describes the
  onboarding form; #12 adds invalid advanced data and the missing-model-after-
  failed-probe block for the Settings form.

## Still open

These are not conflicts and were not settled by the assembly. The surface files
keep the detailed version under **Not decided here**.

- English copy is still to be written for #9, #10, #11, and most of #3 and #7.
- Empty states and defaults still need copy or a value: the new-document
  panel's default type and target mode; drill history's empty state and
  pagination; mid-round quit; `再练一轮` length; the journal's average
  definition and whether `level` events appear as rows; Settings'
  `＋新建档案…` destination and dirty-form behaviour.
- The language catalog behind the 母语/练习语言 pickers is not enumerated; the
  typography policy names seven script rows, and scripts outside them have no
  settled stack or picker rule (#3/#8).
- The journal's second-opinion call still has no stated relationship to the
  shared run frame.
- The rail's 错题本 count semantics and unverified-connection token are not
  stated; the practice-mark read is either `drills.practiceMarks` or a joined
  `journal:list` field; version deletion is not specified.
- The target unit for scripts outside Latin and CJK, and the exact weight value
  for the non-italic fix, are not specified.
- The flat version model does not list `model` or `elapsedMs`, while #12 says
  old reports keep their `model` for provenance. Where that field lives after
  removing the nested `report` is not stated.
- `profile:update` is the one partial-update channel, but the exact payload for
  `levelSuggestionDismissal` is not enumerated.
- Confidence/severity gating has no contract field; any gating remains UI-level
  only (#5/#7).
- Profile deletion, theme/dark mode, update checks, export/import, saved
  connections, and L1/target changes after creation are not v1 surfaces (#12).
- Formal placement exams and exam item banks are out of scope; v1 estimates
  levels from self-selection plus feedback, never automatically (#1).
- The map itself is out of scope: no app code changes during the map (#1).
