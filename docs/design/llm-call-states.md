# LLM call states

Source: [#4](https://github.com/LaiDeJi/Sema/issues/4). Cross-references: #7
(feedback presentation), #9 (journal second-opinion call), #10 (drill generation
and judging), #11 (topics), #12 (Settings probe and logs).

## Scope

One state policy covers every user-facing LLM call: studio feedback (streaming
structured output), saved per-issue follow-up Q&A, drill generation, drill
judging, and topic generation. Drill judging reuses the frame; #9's journal
false-positive second opinion is a lightweight run in the same frame. Every
model-generated action is a run owned by the app process, not by the foreground
surface or profile: it survives renderer navigation and profile switches and
stops only at its explicit, run-id gated Cancel or at app quit. Connection
probes, model-list fetches, and catalog backfills are not runs; they stay
short-lived Settings operations. Chrome copy follows the profile's UI language
(English fallback, #3); model content —
categories, explanations, summaries, why-lines, instructions, follow-up
answers, and judge notes — stays in the user's L1, never mixed (#4, #9, #10,
#11).

## Vocabulary

- A **run** is one user-initiated LLM invocation over an immutable **snapshot**
  (document text, profile language pair + level, prompt inputs). The connection
  is read live at run start, so a retry after fixing the key uses the new key
  (#4); #12 refines this to a snapshot of the record and key at start, with a
  retry being a new run that reads the current record.
- A run **settles** into exactly one outcome: content, empty, or cancelled (#4).
- **Blocked** means there is nothing to send and no request leaves (#4).
- A **version** is one reviewed text together with its report (#4).

## The run model

- One run per owning surface at a time; runs on different surfaces may be
  active at once, regardless of which surface is in the foreground (#4).
- A run belongs to its owning document, issue thread, event, or surface, not to
  the foreground: leaving the surface or switching profiles never cancels it,
  results land under the profile that started them, and the owning surface
  returns to its running state when reopened (#4, #11).
- A follow-up run belongs to one `documentVersionId + issueId` and keeps
  going across navigation or a hidden thread. One issue has at most one live
  follow-up. A retry is a new run that reuses the latest unanswered question;
  it never appends that question again.
- Topic generation is app-lifetime: a live run survives leaving 选题 and a
  profile switch, and the latest settled batch is saved and restored on the
  next visit (#11). Cancel is run-id gated, so a stale cancel never aborts a
  newer run.
- Nothing is persisted while running. Quit or crash drops the run; the next
  launch opens at the last settled state, with no resume. Topic entry never
  starts a new run on its own (#4, #11). Quitting while runs are active first
  shows a native warning with `Return to Sema` and `Quit anyway`; the first
  keeps the calls running, the second drops them. Closing the macOS window is
  not quitting and never stops a run.
- The connection is not retargeted mid-run. #12 states that a run snapshots the
  record and key at start, an in-flight run is never retargeted, and a retry is
  a new run that reads the current record. This is the detailed form of #4's
  "read live" rule.
- One `O_APPEND` writer in the main process handles the log; a full disk drops
  the line and the call lives (#4).

## While a run streams

Status only (#4):

- The inspector header's count slot shows `批改中… · 已收到 N 个问题` (topics
  batch: `正在生成题目…` / `Generating topics…`; single-row Replace:
  `Generating a topic…`; drills: `正在出题…`) under a 2px sliding hairline. The
  hairline is static grey under `prefers-reduced-motion`.
- No partial cards, no marks, no streaming topic text. The one-red mark layer
  never flashes.
- At 20 s a quiet second line appears:
  `比平时久一些… 可以继续等，或取消。`
- 45 s with zero bytes, or the 120 s hard cap, is a timeout failure. The hard cap
  keeps the same kind but says the model had been responding and did not finish.
- During feedback the editor is read-only. A docbar pill reads
  `批改中 · 正文只读` (folded into the top-bar overflow at narrow widths);
  selection and copy still work; the only exit is `取消`.
- Topics generation and Writing feedback use a full-surface loading state: the
  surface underneath is dimmed and non-interactive, `取消` is the only surface
  action, and the left rail stays usable. The studio keeps draft text
  selectable/copyable while its controls are disabled.
- Studio feedback has two explicit modes. **Correctness** streams the issue
  count and settles into a marked report. **Goal-level improvement** streams no
  count and says `正在生成目标水平示范…`; it settles into one exemplar plus L1
  teaching notes. Neither mode renders partial content, and neither flashes the
  red mark layer.
- No stale state exists anywhere.

## Cancel

The run overlay's `取消` is the only cancel control while a run streams — no
second link, no confirmation, and Esc never cancels. Cancel aborts the request,
discards partial content, commits nothing, and restores the previous settled
state. The slot reads `已取消` until the next run; the workspace's own action
(`检查错误` / `重新检查`, `生成目标水平示范` / `重新生成示范`) returns after the
run ends. Cancel after the settle is a no-op (#4). Cancel names a
run id: only that run aborts, and a cancel for a settled or unknown run id is a
no-op. There is no global task center and no global cancel UI; a run is
cancelled from its owning surface, and its state is restored there on return.

## While away from the owning surface

A run that settles while its owning surface is not in the foreground emits one
polite off-surface notice: success or failure plus one `View …` action that
returns to the owning surface and restores its settled state. The notice is
keyed by profile id + run id; a rehydration read is not a settle and emits
nothing. An explicit `取消` is silent. Chrome follows the profile's UI language
(#3, #4). There is no global task center: the owning surface is the only place
to cancel or inspect a run.

## Commit on settle — one atomic step

A successful feedback run writes one immutable snapshot. The two modes commit
different payloads (#4, #7):

```
profiles/<id>/documents/<essayId>.json
  meta        kind, scenarioId, targetWords, timestamps
  working     the live TipTap draft — the only thing regular editing touches
  versions[]  one entry per reviewed text:
              correctness:
                { id, documentId, reviewedAt, text, issues, summaryL1,
                  estimatedLevel, wordCount, model, elapsedMs,
                  reviewKind?, revisionOf?, resolvedIssues?, discussions? }
              improvement:
                { id, documentId, reviewedAt, mode: 'improvement', text,
                  issues: [], wordCount, model, elapsedMs,
                  improvement: { text, notesL1, goalLevel, notesWithheld? } }
```

Every version is self-contained — its text, word count, its own report or
exemplar — so version history always renders fully, and a report never floats
over text it was not computed on. A correctness run on unchanged text reuses the
saved report with no call and writes nothing. A changed text is a revision
check against the latest correctness report: prior issues are either resolved
(`resolvedIssues`) or quoted again under their prior id; a prior quote that no
longer occurs is inferred resolved, and a re-quote without `priorIssueId` keeps
the prior id. An improvement always appends a new version and never carries
issues. It is screened by the shared completeness validator before commit and
again before settle; `finishReason: "length"` is invalid even if the object
parses. A severe unit collapse, an implausible target length, or placeholder
content is fatal and writes nothing. A teaching note whose substantial quotation
appears in neither the draft nor the model text is withheld instead: the
exemplar and the remaining notes commit, and `notesWithheld` records the count.
The latest correctness report is canonical:

- an identical report files exactly one `level` event and no issue events;
- a surviving issue id keeps its original `issue` event address; when only its
  `suggestedFix` or `explanationL1` changes, main appends one
  `issue_revision` event targeting that filing;
- a new issue id appends one `issue` event;
- an issue missing from the new report appends one `issue_retraction` event.

No event is ever mutated or deleted. Journal reads replay these corrections, so
the report, 错题本 list/detail, and drill candidates show the same current
correction while the old events remain append-only history. Changed text
creates a new version, files its issues once, and files one `level` event.
Reports and journal events address the version by `documentVersionId` (#4, #7,
#9). The flat version carries `model` (the modelId at review time) and
`elapsedMs`, satisfying #12's provenance rule. An unchanged re-review keeps
follow-up threads for issue ids that survive; a changed draft starts a new
version without them and leaves the old threads on their original version.
An improvement version appends no `issue`, `level`, or other journal event and
therefore cannot enter stats or drill candidates; it writes only the document
file. A startup migration renames stored versions from the old `refinement` mode
and payload key to `improvement` before any schema-validating pass; it preserves
all version content and unknown fields, and a read-time normalizer covers a
skipped or failed pass. Journal events and historical logs keep their original
values. Review-mode presentation, the version list, and compare affordances are
#7's ([feedback-studio.md](feedback-studio.md)).

A follow-up commits in two atomic steps. The learner's question is appended to
the version's issue thread and written before the request leaves main; on a
complete `{ answerL1 }` response the assistant answer is appended. A failed,
cancelled, or timed-out run commits no answer, but the saved question remains
and is the retry target. The answer is explanatory only: it never rewrites the
document or produces text the app could apply.

## Blocked before a run

The essay's own **practice minimum** gates feedback. It is chosen when the
essay starts: a Sema practice default or a custom value, range 20–2000
(space-delimited scripts count words, Chinese/Japanese count 字, Korean counts
자). These are not official exam requirements (#4, repeated in #7):

| Framework    | Practice minimum                    |
| ------------ | ----------------------------------- |
| CEFR A1–C2   | 30 / 50 / 100 / 150 / 220 / 300     |
| HSK 1–6, 7–9 | 20 / 40 / 60 / 80 / 120 / 200 / 400 |
| JLPT N5–N1   | 50 / 80 / 120 / 160 / 200           |
| TOPIK 1–6    | 40 / 80 / 120 / 200 / 300 / 500     |

The picker UI belongs to the new-document panel
([new-document-panel.md](new-document-panel.md)); this policy consumes the
stored minimum. Below it, no request leaves and the writing footer shows the
inline guard `先写满 N 个词再获取反馈。还差 M 个。` (write mode has no empty
inspector). Drills with an empty journal likewise never call: guard with
`去写作`. Blocked is not a failure (#4).

## Empty

- Correctness with 0 open issues is a success: neutral `0 个待修改` and
  `这次检查没有发现需要修改的错误。`, summary and level impression still shown,
  no marks, no green, no `issue` events. The settled review still files one
  `level` event (#4, #7, #9). An unchanged-text click reuses the saved report
  with no model call and no new event; a revision check files its new errors,
  and a real new error keeps the revision open. A replacement whose corrections
  changed files only the append-only revision/retraction delta. A revision that
  resolves every prior issue and finds no new error settles as
  `settled-empty` and says
  `上次检查的问题都已解决。这次检查没有发现新的错误。` /
  `The issues from the last check are gone. This check found no new errors.`
- Improvement always settles one complete exemplar and an essay-ordered list of
  L1 teaching notes, possibly empty. A shared validator rejects a severe unit
  collapse, an implausible target length, or placeholder content, but a
  teaching-note quotation absent from both the draft and the model drops only
  that note: the exemplar and the remaining notes settle, and `notesWithheld`
  makes the pane show `有 N 条教学提示引用了原文中不存在的话，已隐藏。` /
  `Withheld N teaching notes that quoted text that does not exist.` Dropping
  every note leaves a valid empty notes list. A full-length model may combine or
  split paragraphs freely. It has no empty/issue state and files no journal
  event, so mode 2 never adds stats or drill records (#7, #9, #10).
- Topics with 0 topics and drills with 0 exercises are neutral dead ends
  offering `重试`; topics add `换一个`. The surface exists to yield content
  (#4). #10's drill source is the journal, so an empty journal is blocked, not
  an empty result.

## Failures — eight kinds, reasons only

Each renders as a red `--feedback` headline plus one sentence plus one or two
actions (`重试`, or `检查连接` → Settings › 模型与连接). The same layout appears
everywhere: no modal, no toast-only error, no dead ends. The eight kinds are
network (with local and remote copy), auth, rate, server, model, timeout,
invalid/truncated, and endpoint-rejected. The provider's raw response never
reaches the UI; it goes to the log. Retry is manual only, on the same snapshot;
there are no automatic retries and no silent repair pass. A withheld teaching
note is not a silent repair: the pane names the withheld count from
`notesWithheld`, and the calls log keeps only content-free evidence.
A provider `finishReason: "length"` is invalid/truncated even when the JSON
parses, because the answer was cut off.
Offline is never pre-empted — every run is attempted because local endpoints
need no internet; there is no offline banner (#4).

| Kind                | Headline (zh / en)                          | Sentence (zh / en)                                                                                                                                                                                  |
| ------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| network, local      | 连不上本地服务 / Local server unreachable   | 确认 Ollama 或 LM Studio 已经启动，再重试。 / Make sure Ollama or LM Studio is running, then retry.                                                                                                 |
| network, remote     | 连不上这个端点 / Endpoint unreachable       | 检查网络，或确认服务地址没有改。 / Check your network, or confirm the service address.                                                                                                              |
| auth                | 密钥被拒绝（401） / Key rejected (401)      | 这个服务不接受当前密钥。去设置里更新密钥，回来重试。 / This service rejected the key. Update it in Settings, then retry.                                                                            |
| rate                | 请求太频繁（429） / Rate limited (429)      | 服务限制了每分钟次数。等 N 秒再重试。 / The service limits requests per minute. Wait N seconds and retry.                                                                                           |
| server              | 服务出错（5xx） / Server error (5xx)        | 提供商暂时出错。稍等一下再重试。 / The provider hit a temporary error. Wait a moment and retry.                                                                                                     |
| model               | 模型不可用（404） / Model unavailable (404) | 当前模型 ID 不在这个服务上。去设置里换一个模型。 / This model ID is not on the service. Pick another in Settings.                                                                                   |
| timeout             | 模型没有回应 / No response                  | 45 秒内没有收到任何内容。服务或网络可能卡住了。 / Nothing arrived within 45 seconds. The service or network may be stuck.                                                                           |
| invalid / truncated | 返回内容不完整 / Incomplete response        | 模型这次没有按格式答完。重试通常能解决。 / The model returned an invalid or truncated answer. Retrying usually fixes it.                                                                            |
| rejected            | 请求被拒绝（4xx） / Request rejected (4xx)  | 端点拒绝了这个请求，问题不在模型的回答。检查连接，确认服务地址和请求设置。 / The endpoint rejected this request; the model never produced an answer. Check the connection and the service settings. |

The headline is a category, not a cause: every failure writes `httpStatus` and the redacted `providerMessage` to `userData/logs/llm-errors.jsonl`, so read the last lines there before diagnosing a report. A 4xx outside 401/403/404/429 reports as `rejected`, naming the endpoint as the cause instead of the model's answer.

A hard-cap timeout uses the same `timeout` kind but different copy:
`模型没有答完 / No finished response` and
`模型一直在输出，但 120 秒内没有答完。重试一次。 / The model kept responding but did not finish within 120 seconds. Retry.`

## Verification coupling

Any successful run refreshes the connection's `verifiedAt` — inference is
stronger evidence than `/models`. Auth (401/403) and model-not-found clear it;
network, 429, 5xx, timeout, invalid output, and endpoint rejections do not
touch it. Unverified never
blocks a call (#3). The rail dot and Settings reflect the stamp (#4, #12).

## Prompt contract

Every model feature builds its prompt as one versioned base plus a feature task
and a request context ([prompts.md](prompts.md)). The base carries Sema's
purpose, the learner's L1/target/variety/level/scenarios, shared language and
fidelity rules, and the copyable-suggestion rule. The feature adds positive
requirements, sources, output shape, and limits; the request carries
document-specific data and the fenced source text. Source prose never enters the
base, and the fence is longer than any backtick run in that source. The prompt
version is safe metadata; prompt text is never logged.

## Logs

Global, per the research: `userData/logs/llm-calls.jsonl` — one line per run,
5 MB × 3 rename-rotated — plus `llm-errors.jsonl` (failures only, 2 MB × 2), the
file a user can attach to a report (#4). Fields: `schemaVersion, ts,
appVersion, profileId|null, surface, failureKind, endpointHost` (URL host only),
`model, httpStatus, providerMessage` (secret-redacted, whitespace-collapsed,
≤ 300 chars), `elapsedMs`, and the safe run metadata `feature, mode,
promptVersion, inputUnits, outputUnits, finishReason` when that surface has
them. Improvement success also carries `droppedNotes` (a count) and, when notes
were withheld, `droppedNoteEvidence`: up to five `{ index, script, similarity }`
entries where `script` is `han`, `latin`, or `mixed` and `similarity` is an
approximate 0–1 ratio. Those are numbers and script tags only — no note, quote,
draft, or model prose. `surface` includes `discussion` for saved follow-up runs;
自己写一遍's judgement logs as `feedback` with `feature: shadow-judge`, like the
improvement re-runs it belongs to.
Keys, headers, bodies, prompts, and raw prose have no field — unrepresentable
means unleakable (#4).

One `O_APPEND` writer in the main process, queued and non-fatal: a full disk
drops the line and the call lives. No time-based deletion; `清除日志` belongs to
Settings (#4, [settings.md](settings.md)). Deleting a profile leaves log lines;
the id simply stops appearing. The record type lives in `src/main`, not
`packages/shared` (#4).

## Copy

State and action labels (#4):

| zh                                                 | en                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------ |
| 等待批改                                           | Waiting                                                                  |
| 批改中…                                            | Reviewing…                                                               |
| 已收到 N 个问题                                    | N issues so far                                                          |
| 正在生成题目…                                      | Generating topics…                                                       |
| 正在生成题目…                                      | Generating a topic… (single-row Replace)                                 |
| 正在出题…                                          | Building exercises…                                                      |
| N 个待修改                                         | N to fix                                                                 |
| 没有发现问题                                       | No issues found                                                          |
| 上次检查的问题都已解决。这次检查没有发现新的错误。 | The issues from the last check are gone. This check found no new errors. |
| 示范不完整                                         | Incomplete improvement                                                   |
| 已取消                                             | Cancelled                                                                |
| 批改失败                                           | Review failed                                                            |
| 检查错误                                           | Check errors                                                             |
| 目标水平示范                                       | Goal-level improvement                                                   |
| 生成目标水平示范                                   | Improve to goal level                                                    |
| 正在生成目标水平示范…                              | Writing the goal-level improvement…                                      |
| 教学提示                                           | Teaching notes                                                           |
| 有 N 条教学提示引用了原文中不存在的话，已隐藏。    | Withheld N teaching notes that quoted text that does not exist.          |
| 复制示范文本                                       | Copy goal-level text                                                     |
| 取消                                               | Cancel                                                                   |
| 重试                                               | Retry                                                                    |
| 重新检查                                           | Check again                                                              |
| 重新生成示范                                       | Improve to goal level again                                              |
| 检查连接                                           | Check connection                                                         |
| 写作                                               | Writing                                                                  |
| 批改中 · 正文只读                                  | Reviewing · Text is read-only                                            |

Failure headlines and sentences are in the table above. The 20 s slow line is
`比平时久一些… 可以继续等，或取消。` (#4). English copy is written during
implementation; `en` is the fallback language.

## Presentation tokens

Running = 2px hairline. Failure = `--feedback` red headline plus a 2px left
rule, never a filled red panel — red inside the text is reserved for the
error-marking family (feedback marks and drill target spans); the same red marks
failures and the progress pips. Empty and blocked = the existing neutral dashed
block. No green anywhere. Every state is visible text in the slot, never
colour-only (#4, #9, #10). Destructive actions are neutral in styling and
labels, with confirmation or undo where they lose state; red is not a
destructive action colour.

## Accessibility

One polite live-region announcement per settle, failure, or empty; the
full-surface loading overlay is visual status only and announces nothing while
streaming. The reviewing surface focuses its Cancel control, the only surface
action during a run; no other focus is stolen. Esc stays reserved for popovers
(#4, 2026-11-28).

## Per-surface application

- **Studio feedback.** As above (#4); presentation in
  [feedback-studio.md](feedback-studio.md).
- **Follow-up Q&A.** A lightweight run over one saved issue thread. The
  question is persisted first; main answers from the immutable reviewed text,
  quote, fix, original explanation, language pair, and earlier thread. It is
  status-only and cancellable, and retries reuse the unanswered question.
  Verification and redacted logging follow the shared rules. Presentation is in
  [feedback-studio.md](feedback-studio.md).
- **Topics.** The same frame in the topic-card region. `换掉` and `重新生成`
  are new runs (new prompts; #11 owns candidate display); `重试` reuses the
  snapshot; empty is the neutral dead end (#4). Generation and reroll use a
  full-surface loading state over the dimmed batch: `取消` is the only surface
  action and cancel restores the batch unchanged. The run survives leaving 选题
  and a profile switch; only its own run-id gated Cancel or app quit stops it.
  Profile settings changes during a run do not abort it: it finishes on its
  original snapshot, and the saved batch is invalidated/refreshed after the
  settle or on the next surface read (#11). An off-surface settle yields the
  completion notice, not a global task. Once the provider finishes, the status
  becomes `正在保存题目…` / `Saving topics…` and Cancel disappears while the
  local cache write completes. A failed write settles the batch as session-only
  and says so; it never claims the batch will survive restart. Only the latest
  visible settled batch is durable (#11).
- **Drills.** Batch generation and judging reuse the frame. Generation reports
  `已准备 n / N` (N is the chosen 3/6/12 round length, #10); judging locks the
  answer and offers cancel, and a failed call keeps the answer with retry/skip.
  Main keeps the live round's exercises, attempts, and any in-flight judge
  across navigation; returning restores the verdict and lets the user cancel
  that judge. Only `结束本轮` ends and writes the round (#10). An empty journal
  is blocked, not an empty result (#4, #10).
- **Settings probe.** The provider probe, model-list fetch, and catalog
  backfill are not runs: the probe is the connection test, has its own 8 s
  timeout, writes one error line on failure, and does not write on success
  (#3, #12, [settings.md](settings.md)).
- **Model text (2026-12-21).** One run per `(profileId, topicKey)`: explicit
  generation from the topic snapshot, status-only, settle-once, atomic store
  only on settle (`profiles/<id>/topics/model-texts/`), replacement one-way.
  The typing practice's short note is a lightweight per-run-id call in the
  same frame (the shadow-judgement shape) and writes nothing. Both log as
  `surface: 'model-text'`; see [model-text.md](model-text.md).
- **Journal second opinion.** #9's `标记为误判` call is a lightweight run in
  this frame. Its snapshot is the event's stored sentence + span; it is
  status-only, cancellable, settles once as `认同 / 坚持 / 不可用`, and retries
  manually. It writes no version, document, or event. An offline or failed call
  is the `不可用` outcome, with `这次没能复核` + `照样标记`, and never blocks
  (#9).

## Post-map shared work

`packages/shared`: a `RunState`/failure envelope (the failure-kinds enum), IPC
channels carrying run ids with abort, the essay file schema above,
`JournalEventSchema.documentVersionId`, the per-issue discussion messages /
structured output / run-state schemas, and the level→practice-minimum table in
`levels.ts`. `src/main`: the log writer and the abort wiring. No app code
changes during the map (#4).

## Not decided here

From #4, deferred and now specified elsewhere: review-mode and version-history
presentation (#7), drill taxonomy and judging UI (#10), topic candidates and
reroll (#11), Settings' log row and escape hatches (#12), and the
`estimatedLevel` display threshold (#7 says the practice-minimum gate is the
threshold, so no separate one is needed). This file does not reopen them.

Still unspecified on this policy:

- the exact `RunState`/failure envelope shape and the log `surface` value for
  the second-opinion run;
- whether #12's start-of-run connection snapshot fully replaces #4's "always
  read live" wording, or only clarifies retries;
- the timeout behavior for drill judging (only the feedback 45 s/120 s rules
  are explicit; judging reuses the frame, but its caps are not restated).

## Coherence notes

- **Resolved at assembly:** runs persist across navigation; the shared frame
  applies to every model-generated action (#4, #11).
- **Resolved at assembly:** every settled review files one `level` event,
  zero-issue and unchanged reviews included; versions use the flat
  `documentVersionId` model (#4, #7, #9).
- **Resolved at assembly:** the one red is the error-marking family — feedback
  marks, drill target spans, call failures, progress pips (#4, #9, #10).
- **Settled after assembly:** the journal second opinion is a lightweight run
  in the same frame; the flat version carries `model` + `elapsedMs` (#9).
- **Refinement:** #12's run-start snapshot is more precise than #4's "connection
  always read live"; it preserves the retry-uses-new-key rule.
- **Amendment (2026-11-28):** all model-generated actions are app-lifetime runs
  that survive navigation and profile switches and stop only at a run-id gated
  Cancel or app quit. Topics and Writing feedback show a full-surface loading
  state with a usable rail; off-surface settles give one polite notice with a
  `View …` action, explicit cancellation stays silent, and quitting with active
  runs shows a native warning. A live topic run keeps its original snapshot
  across settings changes and invalidates the batch after settle or next read;
  a live drill round and its in-flight judge survive navigation until `结束本轮`.
  Settings probes, model fetches, and catalog backfills remain outside the run
  model. The eight failure kinds, manual retry, snapshots, settle-once, one-red
  rule, and log policy are unchanged.
