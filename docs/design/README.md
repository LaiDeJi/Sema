# Sema UI/UX specification

This directory is the destination artifact of the wayfinder map
[#1](https://github.com/LaiDeJi/Sema/issues/1). It consolidates the settled
resolutions of the closed decision tickets #2–#12 into one spec file per
surface. It records decisions; it does not make new ones. The assembly ticket
[#13](https://github.com/LaiDeJi/Sema/issues/13) stays open for review.

- Inline `(#N)` citations point to the GitHub issue whose resolution, settle
  comment, or follow-up comment states the claim.
- Where a later comment explicitly amends an earlier resolution, only the
  amended form is normative and the superseded wording is called out.
- Where two resolutions genuinely conflict, the conflict is recorded in the
  relevant file and in [Open cross-check items](#open-cross-check-items)
  instead of being resolved here.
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

**The one red.** `--feedback` is the only red hue. It is never a category hue,
never success, and there is no green. Settled uses are feedback issue marks
(#7) and the journal's rendering of them (#9), the drill target span (#10),
failure headlines (#4), and the red partial/off-target pips (#10). #9's phrase
"Paper's one red is only the feedback mark" is narrower than those uses; see
the cross-check item.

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
automatic retries (#4). A surface that adds an LLM call after #4 must say how it
reuses the frame; the journal's second-opinion call and the topics-leave
behaviour are the open cases.

### Vocabulary

Use these terms consistently:

- **run** — one user-initiated LLM invocation over an immutable snapshot.
- **snapshot** — the document text, profile language pair and level, and prompt
  inputs a run was started with. The connection is read at run start; a retry
  is a new run.
- **settle** — the one atomic end of a run: content, empty, or cancelled.
- **version** — one reviewed text and its own report, stored self-contained.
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

## Open cross-check items

These are conflicts or ambiguities found while consolidating. They are recorded,
not resolved. The recommendation names the ticket that owns the field or rule.

1. **Connection record `modelLabel`.** #3 lists optional `modelLabel?`; #12
   explicitly says the record has no `modelLabel` and derives display strings
   from `name` + `modelId`. Reopen **#3** (or #12) to drop or reinstate the
   field. See [onboarding-profiles.md](onboarding-profiles.md) and
   [settings.md](settings.md).
2. **`credentialId` lifetime.** #3 says "generated once"; #12 says a new
   `credentialId` is created when the origin changes, while same-origin key
   rotation keeps it. Reopen **#3** to align the wording with #12's
   origin-scoped secret lifecycle.
3. **Journal events on an empty or unchanged review.** #4 and #7 say a
   zero-issue report files no journal events; #4 also says an unchanged re-run
   "files nothing". #9 says every settled review records one `level` event,
   including a zero-issue review. Reopen **#4** (with #7's empty-report
   sentence) or #9 to state whether "no journal events" means no `issue` events
   or no events of any kind.
4. **Version record shape and name.** #4 stores
   `{ vid, snapshot, textHash, wordCount, ranAt, report: {...} }` and journals a
   `versionId`; #9 describes a flat
   `{ id, documentId, reviewedAt, text, issues, summaryL1, estimatedLevel,
wordCount }` addressed by `documentVersionId`. Reopen **#4** (the essay-file
   schema owner) to reconcile the shape and field name; #9's journal link can
   then reference the settled field.
5. **Topics leaving an in-flight run.** #4 says a run belongs to its document
   and leaving a surface never cancels it; #11 says leaving 选题 cancels an
   in-flight topic run. Reopen **#4** to scope the never-cancel rule to
   document-bound runs, or #11 to align. See [topics.md](topics.md).
6. **Settings page header action.** #2's page-header template says "one primary
   action"; #12 says Settings has no page-level primary action. Reopen **#2** to
   record the exception (and check topics, which auto-runs and names no primary
   action).
7. **Topics UI copy language.** #11 says "UI copy stays simplified Chinese";
   #3, #4, #9, and #12 settle profile-scoped `en` + `zh-CN` chrome. The sentence
   appears to describe the prototype. Reopen **#11** to scope it to the
   prototype or correct it.
8. **CEFR target examples in topics.** #11 cites "B1 150 词, A2 100"; the
   per-framework table in #4 and #7 is A1–C2 `60/80/100/150/200/250`, i.e. B1
   100 and A2 80. Reopen **#11** to correct the examples.
9. **佐藤 persona language pair.** #10 says 佐藤 is 日本語 → 中文; #9 and #11
   say 日本語 → English. The policy (chrome in UI language, content in L1,
   target prose in the target) is unaffected. Reopen **#10** to fix the
   illustrative persona.
10. **Level-write IPC name.** #9 uses `profiles:updateLevel` (and
    `profiles:dismissLevelSuggestion`); #12 uses `profile:update` for level
    edits. Reopen **#12** (IPC owner) to align the channel set, or #9 to use
    the settings channel.
11. **"One red" wording.** #9 says the red is only the feedback mark; #4 uses
    it for failure headlines, #10 for the drill target span and partial/off
    pips. The settled rule is one red hue and no category hues. Reopen **#9**
    for the wording, or confirm that "mark" covers all of these uses.
12. **CJK fix styling.** #7 renders `suggestedFix` in ink italic; #9 and #10
    forbid faux-italic CJK. Reopen **#7** to add the CJK (and non-italic
    script) treatment for the fix.
13. **Document target/scenario field names.** #4's essay metadata uses
    `wordTarget` and `scenario`; #11's practice-document metadata uses
    `targetWords` and `scenarioId`. Reopen **#4** (the essay-file schema owner)
    to name one set. See [new-document-panel.md](new-document-panel.md) and
    [topics.md](topics.md).

### Superseded text, not open conflicts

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

## Map-level not-decided notes

- The English copy for #9, #10, #11, and most of #3 and #7 is not written yet.
- The language catalog behind the 母语/练习语言 pickers is not enumerated; the
  typography policy names seven script rows. Scripts outside those rows have no
  settled stack or picker policy (#3/#8).
- Confidence/severity gating has no contract field; any gating remains UI-level
  only (#5/#7).
- Profile deletion, theme/dark mode, update checks, export/import, saved
  connections, and L1/target changes after creation are not v1 surfaces (#12).
- Formal placement exams and exam item banks are out of scope; v1 estimates
  levels from self-selection plus feedback, never automatically (#1).
- The map itself is out of scope: no app code changes during the map (#1).
