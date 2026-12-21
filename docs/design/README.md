# Sema UI/UX specification

This directory is the destination artifact of the wayfinder map
[#1](https://github.com/LaiDeJi/Sema/issues/1). It consolidates the settled
resolutions of the closed decision tickets #2–#12 into one spec file per
surface. It records decisions; it does not make new ones. The assembly ticket
[#13](https://github.com/LaiDeJi/Sema/issues/13) closed as completed on
2026-11-21.

- Inline `(#N)` citations point to the GitHub issue whose resolution, settle
  comment, or follow-up comment states the claim.
- Where a later amendment settles an earlier conflict, only the amended form is
  normative; the outcome is recorded in the relevant file and in
  [Resolved during spec assembly](#resolved-during-spec-assembly).
- Questions the assembly did not settle remain listed as not decided in the
  surface files; the README's [Still open](#still-open) section holds only the
  out-of-v1 list.
- Ticket shorthand inside the issues ("ticket 03", "ticket 11") is offset from
  the GitHub numbers; this spec cites the GitHub numbers throughout.

No application code, `prototype/`, or `AGENTS.md` is changed by this spec. The
post-map contract work named in the tickets is carried forward as written.

The `prototype/` review artifacts were retired after implementation. They remain
retrievable at tag `prototype-final`; the surface files in this directory and
the code in `packages/` are the design and behaviour record.

## Files

| File                                             | Surface                                                                            | Source tickets                     |
| ------------------------------------------------ | ---------------------------------------------------------------------------------- | ---------------------------------- |
| [app-shell.md](app-shell.md)                     | One-window shell, left rail, profile foot card, page headers                       | #2, with #3, #4, #9, #10, #12      |
| [onboarding-profiles.md](onboarding-profiles.md) | First run, add-profile, profile fields, provider gate, handoff                     | #3, with #2, #4, #11, #12          |
| [llm-call-states.md](llm-call-states.md)         | Shared run, streaming, cancel, blocked, empty, failure, log policy                 | #4, with #7, #9, #10, #11, #12     |
| [feedback-studio.md](feedback-studio.md)         | Writing surface, correctness and improvement modes, marks, cards, versions         | #7, with #4, #5, #9, #10, #11      |
| [prompts.md](prompts.md)                         | Versioned base + feature + request prompt contract for every model feature         | ADR-0003                           |
| [new-document-panel.md](new-document-panel.md)   | New-document panel, practice minimum, topic-prefilled creation                     | #7 and #11, with #3, #4            |
| [journal-stats.md](journal-stats.md)             | One ledger page, stats band, exclusions, practice marks, level suggestion          | #9, with #2, #4, #7, #10, #11, #12 |
| [drill-mode.md](drill-mode.md)                   | Journal-sentence drills, 3/6/12 rounds, judging, practice history                  | #10, with #4, #9, #12              |
| [topics.md](topics.md)                           | Explicit topic generation, durable latest batch, reroll, freshness, handoff        | #11, with #4, #7, #9, #10          |
| [model-text.md](model-text.md)                   | The studio's fourth tab: per-topic model text, typing practice, own topic          | 2026-12-21 product decision        |
| [settings.md](settings.md)                       | Settings window: profile preferences, app-level connection, advanced options, logs | #12, with #2, #3, #4, #9           |
| [typography.md](typography.md)                   | Per-script prose stacks, metrics, spacing, quotes, RTL posture                     | #6 and #8, with #3, #7, #9, #10    |

## Shared conventions

Every surface file assumes the following. A file repeats a convention only
where its own behaviour depends on it.

### Paper

Paper is the settled theme (`packages/app/src/renderer/src/styles.css`) in two
variants — Paper (light) and Night (dark graphite), one app-wide Appearance
choice defaulting to System (ADR-0008); themes B/C remain out of scope (#1).
Design tokens are used by name, not by new hex values.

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
| `--improve-inserted`                           | `#2f6b4f`                         | improved wording text           |
| `--improve-inserted-soft`                      | `#e7f1e9`                         | improved wording wash           |
| `--radius`                                     | `4px`                             | controls and cards              |

`--prose-size: 19px` and `--prose-leading: 1.85` are the pre-policy prose
tokens; [typography.md](typography.md) replaces them with per-script metrics
post-map (#8).

**The one red.** `--feedback` is the only red hue, with one meaning: the
error-marking family. It is used for feedback marks (#7, #9), drill target
spans (#10), call failures (#4), and the red partial/off-target progress pips
(#10). It is never a category hue, never success, and never decoration.

**The one green.** `--improve-inserted` on `--improve-inserted-soft` is the only
green pair, with one meaning: wording the goal-level model improved (#7). It is
never success, never an error mark, and never decoration; the grey
strike-through on replaced wording is its counterpart.

### Typography

Prose uses one stack and one metric set per target script; the table and rules
are in [typography.md](typography.md) (#8). Line-height is always unitless;
CJK is never faux-italicised (#9, #10). UI chrome stays on the Inter family and
uses the named scale `--type-micro` (10.5px), `--type-label` (11.5px),
`--type-caption` (12px), `--type-small-control` (12.5px, compact buttons),
`--type-control` (13px, default buttons), `--type-body` (14px), and
`--type-section` (20px) in place of ad-hoc chrome sizes; scrim, focus-ring, and
small-label recipes are shared. Button text and padding keep their prior
density; only prose sizes are script-specific. Page headings use `text-balance`; brand/identifier text carries
`translate="no"`. The suggested fix is weight 600, ink only, in every script.
Target units follow script class: space-delimited scripts count words, CJK
counts `字`. The language
catalog is the seven-row typography set; there is no "other" escape hatch (#3,
#8).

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
- The exact `zh-CN` strings are settled where a ticket quotes them. English copy
  is written per surface during implementation; `en` is the fallback language.
  #4 and #12 already quote their English strings.

### Shared call states

The policy in [llm-call-states.md](llm-call-states.md) applies to the calls #4
enumerates: one user-initiated **run** over an immutable **snapshot**,
status-only streaming, a single settle, exactly one outcome (content, empty, or
cancelled), eight failure kinds with reasons only, manual retry, and no
automatic retries (#4). Runs are app-lifetime: every model-generated action —
feedback, issue discussion, journal second opinion, topics, drill generation and
judging — survives navigation and profile switches and stops only at its
explicit, run-id gated Cancel or at app quit (#4, #9, #10, #11). Topics and
Writing feedback show a full-surface loading state; an off-surface settle gives
one polite notice with a `View …` action, while explicit cancellation is silent.
There is no global task center or global cancel UI; run state is restored on the
owning surface. Settings probes, model-list fetches, and catalog backfills are
not runs (#12). The journal's second-opinion call reuses the frame as a
lightweight run (snapshot = the event's stored sentence + span; status-only,
cancellable, one settle, manual retry, no writes) (#9).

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
- **improvement** — one goal-level exemplar and an essay-ordered list of L1
  teaching notes (possibly empty), stored on its own version; never issues,
  stats, or drill records.
- **issue** — one model-found problem with quote, span, free-form L1 category,
  suggested fix, and `explanationL1`.
- **mark** — the in-text rendering of an issue or of a drill target span.
- **card** — the inspector entry for one issue.
- **inspector** — the studio's right-hand correctness column; write mode and
  improvement have no inspector.
- **docbar** — the studio's 54px document bar.
- **studio** — the writing and review surface.
- **journal event** — an append-only record in `journal/events.jsonl`; kinds
  are `issue`, `issue_revision`, `issue_retraction`, `level`, and `exclusion`
  (#9).
- **impression** — one framework-qualified `estimatedLevel` recorded by a
  settled review.
- **drill round** — one generated set of exercises and its session record.
- **topic batch** — one generated set of up to three candidates; the latest
  visible batch is durable per profile, with no archive.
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
   estimatedLevel, wordCount; the later settle adds `model` + `elapsedMs`.
   There is no `vid`, `ranAt`, or nested `report` (#4, #9).
5. **Runs survive navigation and profile switches.** Every model-generated
   action is app-lifetime; only its explicit run-id gated Cancel or app quit
   stops it. Topics no longer cancel on leaving 选题 (#4, #11).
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

## Settled after assembly

The #13 settle comments on #2, #3, #7, #8, #9, #10, and #12 close the remaining
open items. Each line is the normative outcome.

1. **New-document defaults.** The fresh panel defaults to `自由写作`, preselects
   the suggested target, and keeps `自定义` one tap away; a topic prefill sets
   `练习` itself (#7). The target is now called a practice minimum; see
   [Amendments after assembly](#amendments-after-assembly).
2. **Drill history.** All rounds list newest-first with no pagination in v1; the
   empty state reads `还没有练习记录。完成一轮练习后，这里会保留每一轮。`
   Navigation no longer ends or saves a round: main keeps exercises, attempts,
   and any in-flight judge; returning restores the verdict and lets the user
   cancel the judge. `结束本轮` is the only explicit finish and writes the
   judged/skipped exercises; `再练一轮` reuses the scope and chosen length
   (#10).
3. **Journal.** `level` events never render as rows and feed the stats band only,
   with no computed average; `练过 n 次` is computed by main and attached to
   `journal:list` at read time; versions are never individually deleted; the
   second-opinion call is a lightweight run (stored sentence + span snapshot,
   status-only, cancellable, one settle of 认同 / 坚持 / 不可用, manual retry, no
   version/document/event writes); the flat version carries `model` +
   `elapsedMs` (#9).
4. **Rail.** The 错题本 badge counts all-time non-excluded `issue` events,
   matching the page header; an unverified connection shows a hollow dot plus
   `未验证` in tertiary ink, and tapping it re-probes (#2).
5. **Language catalog.** The 母语/练习语言 pickers draw from the seven-row
   typography catalog, with no "other" escape hatch; Arabic and Hebrew remain
   L1-display entries, not target choices (#3, #8).
6. **Typography.** The suggested fix is weight 600, ink only. Target units follow
   script class: space-delimited scripts count words, CJK counts `字` (#7, #8).
   Korean is amended to `자` in [Amendments after assembly](#amendments-after-assembly).
7. **Settings.** `＋新建档案…` opens #3's add-profile flow and returns to
   Settings; a mid-edit `connection:changed` keeps the draft with
   `连接已被一次运行更新 —— 继续编辑，或重新测试。` and save re-probes; the
   `levelSuggestionDismissal` payload is `{ at, framework, level }` through
   `profile:update` (#12).
8. **Confidence/severity.** There is no contract field; any gating stays
   UI-level only. This is a recorded stance, not a gap (#5, #7).
9. **Topics entry and durability.** Opening 选题 waits for `生成`; the latest
   visible batch survives restart even when unused. Effective
   level/variety/scenario changes clear the batch only after confirmation.
   Every candidate carries a required example opening. Regenerate is one-way
   after settle, with no previous-batch undo. ADR-0002 (as amended by ADR-0007)
   and `topics.md` are normative (#11, #44).

## Amendments after assembly

### 2026-11-25 — Sema practice minimums

The per-level length default is a **Sema practice minimum**, not an official exam
requirement. It supersedes the assembly word-target table and the CJK-only unit
line in [Settled after assembly](#settled-after-assembly):

| Framework    | Practice minimum                    |
| ------------ | ----------------------------------- |
| CEFR A1–C2   | 30 / 50 / 100 / 150 / 220 / 300     |
| HSK 1–6, 7–9 | 20 / 40 / 60 / 80 / 120 / 200 / 400 |
| JLPT N5–N1   | 50 / 80 / 120 / 160 / 200           |
| TOPIK 1–6    | 40 / 80 / 120 / 200 / 300 / 500     |

The custom range is 20–2000. The UI calls the suggested value `<level band> 推荐 · N`
/ `<level band> recommendation · N`; the hard feedback gate remains. Korean character counts use
`자`, not `字`. Source: product decision in the 2026-11-25 implementation thread, informed
by [the writing-length research](../research/word-count-requirements-by-language.md);
the surface detail is [new-document-panel.md](new-document-panel.md).

### 2026-11-28 — app-lifetime runs and run chrome

Implementation settled the run boundary and its chrome across surfaces. The
normative form is in [llm-call-states.md](llm-call-states.md),
[topics.md](topics.md), [drill-mode.md](drill-mode.md),
[app-shell.md](app-shell.md), and [typography.md](typography.md):

- Every model-generated action survives navigation and profile switches:
  feedback reviews, issue discussions, journal second opinions, topic
  generation/rerolls, drill generation, and drill judging. A run stops only at
  its explicit, run-id gated Cancel or at app quit. There is no global task
  center or global cancel UI; run state is restored on the owning surface.
  Connection probes, model-list fetches, and catalog backfills remain
  short-lived Settings operations, not runs.
- Topics generation and Writing feedback use a full-surface loading state: the
  surface under the run is dimmed and non-interactive, Cancel is its only
  action, and the left rail stays usable. One polite off-surface completion
  notice reports success or failure with a `View …` action back to the owning
  surface; explicit cancellation is silent. Quitting with active runs shows a
  native warning with `Return to Sema` and `Quit anyway`; the first keeps calls
  running, the second drops them. Closing the macOS window is not quitting.
- Leaving drills neither ends nor saves a round. Main keeps exercises, attempts,
  and an in-flight judge; returning restores the verdict and lets the user
  cancel the judge. `结束本轮` is the only explicit finish. Profile settings
  changes do not abort a live topic run: it finishes on its original snapshot
  and the batch is invalidated/refreshed after settle or on the next surface
  read.
- Chrome changes: Topics drops decorative 01/02/03 ordinals while scenario,
  focus, and target stay the row identity; the drill summary is one divided
  results band with Fixed primary; the studio top bar carries one kind label,
  keeps New Document and the read-only state in one overflow at narrow widths,
  and keeps title + workspace switch (`写作 / 检查错误 / 目标水平示范`) +
  version + overflow. The workspace action lives in the workspace: Writing's
  `检查错误` / `生成目标水平示范` in its footer, correctness's `重新检查` in the
  report summary, and improvement's `重新生成示范` in its pane; write mode has one
  manuscript column and no empty inspector, correctness has text + inspector,
  and improvement has two manuscript columns + a teaching-notes strip; New
  Document uses the shared scrim, a viewport-capped height, scrollable fields,
  and a sticky footer; `.doc-editor .tiptap` has a visible focus ring. A named UI
  chrome scale (`--type-micro/label/caption/small-control/control/body/section`)
  replaces ad-hoc sizes without increasing button text or padding, with shared
  scrim/focus-ring/small-label recipes; global custom
  scrollbars and reduced-motion behaviour remain. Paper red stays reserved for
  error marking, failures, pips, and drill target spans; destructive actions
  use neutral styling, labels, and confirmation or undo (Topics Regenerate is
  the explicit exception: one-way after settle, with `取消` during the live run;
  see the 2026-12-05 amendment).
- Smoke coverage follows the same boundary: `smoke-topics` inverts the old
  cancel-on-leave assertion, `smoke-drills` replaces navigation-flush with
  navigation-during-generation and navigation-during-judge restoration, and
  `smoke-studio` checks the full-surface review state with a usable rail. The
  restart replay smokes remain green; narrow-width CDP screenshots cover
  Topics, the studio top bar, drill summary, and New Document.

### 2026-12-05 — Topics Regenerate is one-way after settle

The previous-batch `上一批` / "Previous batch" undo is removed from Topics
([#44](https://github.com/LaiDeJi/Sema/issues/44)). It carried a contract field,
a dedicated IPC channel, a main-process undo handler with its own run-reset
semantics, and refinement-comparison bookkeeping for an affordance that was
rarely used. The normative form is in
[topics.md](topics.md) and
[ADR-0007](../adr/0007-regenerate-is-one-way.md), which supersedes ADR-0002
decision 3 and amends its decision 6 undo clause:

- A settled whole-batch `重新生成` / `Regenerate` replaces the visible batch
  one-way, with no confirm dialog and no undo. `取消` during the live run remains
  the only way back, and the old batch stays visible and unchanged until the
  run is cancelled or replaced.
- `TopicSurfaceSnapshot` carries only the visible batch; `topics:undo`, its
  preload member, and `sameTopicRefinement` are gone. Main keeps one visible
  batch per profile.
- No data migration: the undo target was session-only memory, while
  `profiles/<id>/topics/last-batch.json` stores only the visible batch. The
  durable latest batch from ADR-0002 decisions 1–2 is unchanged.
- This is the explicit exception to the 2026-11-28 destructive-action rule:
  after settle the old unused candidates are gone, and the live-run `取消` is
  the only recovery.

### 2026-12-09 — Sema brand application

The settled Quote S identity now appears in the app chrome. This supersedes the
rail's no-header rule in [app-shell.md](app-shell.md) and the 18px italic
onboarding wordmark in [onboarding-profiles.md](onboarding-profiles.md):

- The rail opens with a 36px brand row: the 96px horizontal lockup while the
  rail is expanded (208px), and the 28px symbol while it is collapsed (64px).
  The active profile remains in the foot card.
- The onboarding and add-profile headers use the same 96px horizontal lockup.
  The wordmark is an outlined image with `Sema` alt text, not translatable text.
- Packaged icons come from `packages/app/build/` (`icon.icns`, `icon.ico`,
  `icon.png`); the full kit and usage rules live in `brand/`.

Source: product decision in the 2026-12-09 branding thread.

### 2026-12-21 — Model text: the fourth studio tab (ADR-0011)

The studio gains a `范文` / Model text workspace beside Writing, Correctness,
and Goal-level improvement: one durable model text, written at the goal
level, per `(profileId, topic.key)` at `profiles/<id>/topics/model-texts/`, generated
from the topic alone (never a draft), copy-only, with session-only typing
practice. Topics rows gain a `范文` action (draft-less when no document
exists yet — nothing is created) and an own-topic entry (`自拟题目`) whose
panel-created practice document carries a fixed custom topic. The normative
form is [model-text.md](model-text.md) and
[ADR-0011](../adr/0011-model-text-fourth-studio-tab.md).

### 2026-12-10 — Appearance: Night mode (ADR-0008)

Night supersedes the Paper-fixed stance recorded above and in #1/#12. The
normative form is ADR-0008; the surface detail is in
[settings.md](settings.md) and [onboarding-profiles.md](onboarding-profiles.md):

- One app-wide Appearance choice (`system` / `light` / `night`), defaulting
  to `system` until manually changed; stored on the app-level `profiles.json`
  record (absent or invalid reads as System) and written via `appearance:set`.
- Night is the dark Paper variant in neutral graphite: the same tokens
  remapped under `[data-appearance-scheme='night']`, with the one red and one
  green keeping their meanings at raised lightness. Light Paper is unchanged.
- Main applies the choice to `nativeTheme.themeSource` and the window
  background before the first window and on every change or OS flip, so a
  forced Night never flashes light; the renderer resolves the same choice
  through `resolveAppearance` in `packages/shared`.
- Entry points in v1 are the Settings profile-pane row and the profile-form
  picker (both labelled app-wide). No rail toggle, no clock schedule.

## Carried to implementation

English copy is not a separate design decision. Each surface writes its `en`
strings during implementation; `en` is the fallback language. The `zh-CN`
strings quoted in the surface files and the `en` strings quoted in #4 and #12
are the starting point.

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

Only the parked out-of-v1 items remain here; implementation-level details still
live in each surface's **Not decided here**.

- Profile deletion. If it is added, it lives in Settings below a divider; the
  destructive flow is its own design (#12).
- Update checks and an About surface beyond a version line (#12).
- Export/import/backup and a data-folder link (#12).
- A saved-connections shelf or per-profile providers (#12).
- Changing L1/target after creation; create a new profile (#12).
- An http-to-remote warning, if it is added; it belongs to the shared provider
  form (#12).
- Manual category merge/rename, planned post-v1; exact strings stay in v1 (#9).
- Provider preset catalogs, remote model metadata, fallback chains, and multi-wire
  adapters (#3, #12).
- Formal placement exams and exam item banks; v1 estimates levels from
  self-selection plus feedback, never automatically (#1).
- The AGENTS.md v1 exclusions remain out of scope: sync, collaboration, SRS
  scheduling, offline/local models, telemetry, code signing, QR
  pairing/companion mode.
- The map itself: no app code changes during the map (#1).
