# LLM call states

Source: [#4](https://github.com/LaiDeJi/Sema/issues/4). Cross-references: #7
(feedback presentation), #9 (journal second-opinion call), #10 (drill generation
and judging), #11 (topics), #12 (Settings probe and logs).

## Scope

One state policy covers every user-facing LLM call: studio feedback (streaming
structured output), drill generation, drill judging, and topic generation.
Drill judging reuses the frame; #9 later added the journal's false-positive
second-opinion call, whose participation in this frame is an open item (see
Not decided here). Chrome copy follows the profile's UI language (English
fallback, #3); model content — categories, explanations, summaries, why-lines,
instructions, and judge notes — stays in the user's L1, never mixed (#4, #9,
#10, #11).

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

- One run per surface at a time; feedback and topics may run concurrently on
  different surfaces (#4).
- A feedback run belongs to its document, not to the foreground: leaving the
  surface or switching profiles never cancels it, results land on the document
  under the profile that started them, and the studio returns to its running
  state (#4).
- Nothing is persisted while running. Quit or crash drops the run; the next
  launch opens at the last settled state, with no resume (#4).
- The connection is not retargeted mid-run. #12 states that a run snapshots the
  record and key at start, an in-flight run is never retargeted, and a retry is
  a new run that reads the current record. This is the detailed form of #4's
  "read live" rule.
- One `O_APPEND` writer in the main process handles the log; a full disk drops
  the line and the call lives (#4).

## While a run streams

Status only (#4):

- The inspector header's count slot shows `批改中… · 已收到 N 个问题` (topics:
  `正在生成题目…`; drills: `正在出题…`) under a 2px sliding hairline. The
  hairline is static grey under `prefers-reduced-motion`.
- No partial cards, no marks, no streaming topic text. The one-red mark layer
  never flashes.
- At 20 s a quiet second line appears:
  `比平时久一些… 可以继续等，或取消。`
- 45 s with zero bytes, or the 120 s hard cap, is the same timeout failure.
- During feedback the editor is read-only. A docbar pill reads
  `批改中 · 正文只读`; selection and copy still work; the only exit is `取消`.
- No stale state exists anywhere.

## Cancel

The surface's primary action becomes `取消` while running — no second link, no
confirmation, and Esc never cancels. Cancel aborts the request, discards partial
content, commits nothing, and restores the previous settled state. The slot
reads `已取消` until the next run; the button immediately returns to
`获取反馈 / 重新批改`. Cancel after the settle is a no-op (#4).

## Commit on settle — one atomic step

A successful feedback run appends a version and files its issues, once,
together (#4):

```
profiles/<id>/documents/<essayId>.json
  meta        kind, scenario, wordTarget, timestamps
  working     the live TipTap draft — the only thing regular editing touches
  versions[]  one entry per reviewed text:
              { vid, snapshot, textHash, wordCount, ranAt,
                report: { issues, summaryL1, estimatedLevel, model, elapsedMs } }
```

Every version is self-contained — its text, word count, its own issues, summary,
and level impression — so version history always renders fully, and a report
never floats over text it was not computed on. Re-running on an unchanged text
replaces that version's report and files nothing; changed text creates a new
version and files its issues once. Journal events carry `versionId`, so stats
attribute errors to versions and `seen N×` grows across them (#4).

**Open conflicts.** #9 describes the version as a flat
`{ id, documentId, reviewedAt, text, issues, summaryL1, estimatedLevel,
wordCount }` and journals a `documentVersionId`; #4 uses `vid`, `ranAt`, a
nested `report`, and `versionId`. #4 and #7 also say an empty report files no
journal events, while #9 says every settled review records one `level` event,
including a zero-issue review. Do not implement one shape until #4 or #9 is
reopened; see [README.md](README.md#open-cross-check-items). Review-mode
presentation, the version list, and compare affordances are #7's
([feedback-studio.md](feedback-studio.md)).

## Blocked before a run

The essay's own **word target** gates feedback. It is chosen when the essay
starts: a level-recommended default or a custom value, range 50–2000 (words for
Latin-script targets, characters for CJK). Recommendations (#4, repeated in
#7):

| Framework    | Values                                 |
| ------------ | -------------------------------------- |
| CEFR A1–C2   | 60 / 80 / 100 / 150 / 200 / 250        |
| HSK 1–6, 7–9 | 50 / 100 / 150 / 200 / 250 / 300 / 350 |
| JLPT N5–N1   | 80 / 120 / 160 / 200 / 250             |
| TOPIK 1–6    | 100 / 150 / 200 / 250 / 300 / 350      |

The picker UI belongs to the new-document panel
([new-document-panel.md](new-document-panel.md)); this policy consumes the
stored target. Below it, no request leaves and the inspector shows the inline
guard `先写满 N 个词再获取反馈。还差 M 个。` Drills with an empty journal likewise
never call: guard with `去写作`. Blocked is not a failure (#4).

## Empty

- Feedback with 0 issues is a success: neutral `没有发现问题`, a `0 个问题`
  slot, summary and level impression still shown, no marks, no green, no
  journal events (#4, #7). The last clause conflicts with #9's level event; see
  the conflict above.
- Topics with 0 topics and drills with 0 exercises are neutral dead ends
  offering `重试`; topics add `换一个`. The surface exists to yield content
  (#4). #10's drill source is the journal, so an empty journal is blocked, not
  an empty result.

## Failures — seven kinds, reasons only

Each renders as a red `--feedback` headline plus one sentence plus one or two
actions (`重试`, or `检查连接` → Settings › 模型与连接). The same layout appears
everywhere: no modal, no toast-only error, no dead ends. The seven kinds are
network (with local and remote copy), auth, rate, server, model, timeout, and
invalid/truncated. The provider's raw response never reaches the UI; it goes to
the log. Retry is manual only, on the same snapshot; there are no automatic
retries and no silent repair pass.
Offline is never pre-empted — every run is attempted because local endpoints
need no internet; there is no offline banner (#4).

| Kind                | Headline (zh / en)                          | Sentence (zh / en)                                                                                                        |
| ------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| network, local      | 连不上本地服务 / Local server unreachable   | 确认 Ollama 或 LM Studio 已经启动，再重试。 / Make sure Ollama or LM Studio is running, then retry.                       |
| network, remote     | 连不上这个端点 / Endpoint unreachable       | 检查网络，或确认服务地址没有改。 / Check your network, or confirm the service address.                                    |
| auth                | 密钥被拒绝（401） / Key rejected (401)      | 这个服务不接受当前密钥。去设置里更新密钥，回来重试。 / This service rejected the key. Update it in Settings, then retry.  |
| rate                | 请求太频繁（429） / Rate limited (429)      | 服务限制了每分钟次数。等 N 秒再重试。 / The service limits requests per minute. Wait N seconds and retry.                 |
| server              | 服务出错（5xx） / Server error (5xx)        | 提供商暂时出错。稍等一下再重试。 / The provider hit a temporary error. Wait a moment and retry.                           |
| model               | 模型不可用（404） / Model unavailable (404) | 当前模型 ID 不在这个服务上。去设置里换一个模型。 / This model ID is not on the service. Pick another in Settings.         |
| timeout             | 模型没有回应 / No response                  | 45 秒内没有收到任何内容。服务或网络可能卡住了。 / Nothing arrived within 45 seconds. The service or network may be stuck. |
| invalid / truncated | 返回内容不完整 / Incomplete response        | 模型这次没有按格式答完。重试通常能解决。 / The model returned an invalid or truncated answer. Retrying usually fixes it.  |

## Verification coupling

Any successful run refreshes the connection's `verifiedAt` — inference is
stronger evidence than `/models`. Auth (401/403) and model-not-found clear it;
network, 429, 5xx, timeout, and invalid output do not touch it. Unverified never
blocks a call (#3). The rail dot and Settings reflect the stamp (#4, #12).

## Logs

Global, per the research: `userData/logs/llm-calls.jsonl` — one line per run,
5 MB × 3 rename-rotated — plus `llm-errors.jsonl` (failures only, 2 MB × 2), the
file a user can attach to a report (#4). Fields: `schemaVersion, ts,
appVersion, profileId|null, surface, failureKind, endpointHost` (URL host only),
`model, httpStatus, providerMessage` (secret-redacted, whitespace-collapsed,
≤ 300 chars), `elapsedMs`. Keys, headers, bodies, and prompts have no field —
unrepresentable means unleakable (#4).

One `O_APPEND` writer in the main process, queued and non-fatal: a full disk
drops the line and the call lives. No time-based deletion; `清除日志` belongs to
Settings (#4, [settings.md](settings.md)). Deleting a profile leaves log lines;
the id simply stops appearing. The record type lives in `src/main`, not
`packages/shared` (#4).

## Copy

State and action labels (#4):

| zh                | en                            |
| ----------------- | ----------------------------- |
| 等待批改          | Waiting                       |
| 批改中…           | Reviewing…                    |
| 已收到 N 个问题   | N issues so far               |
| 正在生成题目…     | Generating a topic…           |
| 正在出题…         | Building exercises…           |
| N 个问题          | N issues                      |
| 没有发现问题      | No issues found               |
| 已取消            | Cancelled                     |
| 批改失败          | Review failed                 |
| 获取反馈          | Get feedback                  |
| 取消              | Cancel                        |
| 重试              | Retry                         |
| 重新批改          | Review again                  |
| 检查连接          | Check connection              |
| 回到写作          | Back to writing               |
| 批改中 · 正文只读 | Reviewing · Text is read-only |

Failure headlines and sentences are in the table above. The 20 s slow line is
`比平时久一些… 可以继续等，或取消。` (#4); its English string is not quoted in
the ticket.

## Presentation tokens

Running = 2px hairline. Failure = `--feedback` red headline plus a 2px left
rule, never a filled red panel — red inside the text stays exclusively for
issue marks. Empty and blocked = the existing neutral dashed block. No green
anywhere. Every state is visible text in the slot, never colour-only (#4).

## Accessibility

One polite live-region announcement per settle, failure, or empty; nothing
during streaming; no focus stealing; Esc stays reserved for popovers (#4).

## Per-surface application

- **Studio feedback.** As above (#4); presentation in
  [feedback-studio.md](feedback-studio.md).
- **Topics.** The same frame in the topic-card region. `换一个` is a new run
  (new prompt; #11 owns candidate display); `重试` reuses the snapshot; empty is
  the neutral dead end (#4). #11 adds that leaving 选题 cancels an in-flight run
  and that the old batch stays usable during a reroll; the leave-cancel rule
  conflicts with this file's run model (see below).
- **Drills.** Batch generation and judging reuse the frame. Generation reports
  `已准备 n / N` (N is the chosen 3/6/12 round length, #10); judging locks the
  answer and offers cancel, and a failed call keeps the answer with retry/skip.
  An empty journal is blocked, not an empty result (#4, #10).
- **Settings probe.** The provider probe is not a run: it is the connection
  test, has its own 8 s timeout, writes one error line on failure, and does not
  write on success (#3, #12, [settings.md](settings.md)).
- **Journal second opinion.** #9 adds a small `generateObject` call for
  `标记为误判`, with status copy `正在请模型复核…`, a failure fallback
  `这次没能复核` + `照样标记`, and no blocking. Its participation in the shared
  run frame (cancel, timeout, seven failure kinds, logging) is not stated; see
  Not decided here.

## Post-map shared work

`packages/shared`: a `RunState`/failure envelope (the seven-kinds enum), IPC
channels carrying run ids with abort, the essay file schema above,
`JournalEventSchema.versionId`, and the level→word-recommendation table in
`levels.ts`. `src/main`: the log writer and the abort wiring. No app code
changes during the map (#4).

## Not decided here

From #4, deferred and now specified elsewhere: review-mode and version-history
presentation (#7), drill taxonomy and judging UI (#10), topic candidates and
reroll (#11), Settings' log row and escape hatches (#12), and the
`estimatedLevel` display threshold (#7 says the word-target gate is the
threshold, so no separate one is needed). This file does not reopen them.

Still unspecified on this policy:

- whether the journal's second-opinion call uses the shared run frame, and
  whether it can run while another surface's run is active;
- the exact `RunState`/failure envelope shape and the log `surface` values for
  the second-opinion call;
- the journal-event outcome for an empty or unchanged review (the #4/#7 vs #9
  conflict);
- whether #12's start-of-run connection snapshot fully replaces #4's "always
  read live" wording, or only clarifies retries;
- the English copy for the slow line and for surfaces that do not quote it;
- the timeout behavior for drill judging (only the feedback 45 s/120 s rules
  are explicit; judging reuses the frame, but its caps are not restated).

## Coherence notes

- **Open conflict:** topics leaving an in-flight run. #4 says a run belongs to
  its document and leaving a surface never cancels it; #11 says leaving 选题
  cancels. Reopen #4 to scope the rule, or #11 to align.
- **Open conflict:** empty/unchanged reviews and journal events. #4/#7 say no
  journal events; #9 says one `level` event per settled review. Reopen #4 (or
  #9).
- **Open conflict:** version record shape and `versionId` vs
  `documentVersionId`. Reopen #4 (schema owner) to reconcile with #9.
- **Refinement:** #12's run-start snapshot is more precise than #4's "connection
  always read live"; it preserves the retry-uses-new-key rule.
- **Wording:** #4's "red inside the text stays exclusively for issue marks"
  does not cover #10's drill target span, which is also red. The one-red rule is
  one hue, not one component; see [README.md](README.md#open-cross-check-items).
