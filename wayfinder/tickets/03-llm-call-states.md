---
id: '03'
title: LLM call states
type: grilling
status: closed
claimed_by: 'ui session'
blocked_by: []
created: 2026-11-19
---

## Question

The app calls a language model in several places: studio feedback (streaming
structured output), drills, topic generation. Decide one states policy for the
whole app: what the user sees while a call streams, and on error, retry,
cancel, offline, and empty results. Deliver spec-ready prose. Every surface
reuses this policy, presented the Paper way — the prototype's "等待批改"
waiting state in the inspector is the seed.

## Resolution

Prototype: [sema-call-states-prototype.html](../../prototype/sema-call-states-prototype.html)
— 21 scenes in Paper (idle, running, slow, timeout, the seven failures, empty,
blocked, cancelled, settled, topics/drills running and empty, settings), with
working controls: 获取反馈 runs, 取消 cancels, 重试 recovers, 检查连接 opens the
connection. Settled by grilling, 2026-11-20: one states policy for every LLM
call — studio feedback (streaming structured output), drill generation, topic
generation; drill judging calls reuse the frame once ticket 09 settles their
shape. Log/session mechanism research:
[llm-logs-and-sessions-hermes-opencode.md](../research/llm-logs-and-sessions-hermes-opencode.md).

**Vocabulary.** A **run** is one user-initiated LLM invocation over an immutable
**snapshot** (document text, profile language pair + level, prompt inputs; the
connection is always read live, so a retry after fixing the key uses the new
key). A run **settles** into exactly one outcome: content, empty, or cancelled.
**Blocked** means there is nothing to send, and no request leaves. A **version**
is one reviewed text together with its report. Chrome copy ships in the
profile's UI language (English fallback, ticket 02); model content — categories,
explanations, summary — stays in the user's L1, never mixed.

**The run model.** One run per surface at a time; feedback and topics may run
concurrently on different surfaces. A run belongs to its document, not to the
foreground: leaving the surface or switching profiles never cancels it, results
land on the document under the profile that started them, and the studio returns
to its running state. Nothing is persisted while running — quit or crash drops
the run; the next launch opens at the last settled state, with no resume.

**While a run streams.** Status only. The inspector header's count slot shows
批改中… · 已收到 N 个问题 (topics 正在生成题目…, drills 正在出题…) under a 2px
sliding hairline (static grey under `prefers-reduced-motion`). No partial cards,
no marks, no streaming topic text: the one-red mark layer never flashes. At 20 s
a quiet second line appears: 比平时久一些… 可以继续等，或取消。 45 s with zero
bytes, or the 120 s hard cap, is the same timeout failure. During feedback the
editor is read-only — a docbar pill reads 批改中 · 正文只读, selection and copy
still work, and the only exit is 取消. No stale state exists anywhere.

**Cancel.** The surface's primary action becomes 取消 while running — no second
link, no confirmation, Esc never cancels. Cancel aborts the request, discards
partial content, commits nothing, and restores the previous settled state; the
slot reads 已取消 until the next run; the button immediately returns to 获取反馈
/ 重新批改. Cancel after the settle is a no-op.

**Commit on settle — one atomic step.** A successful feedback run appends a
version and files its issues, once, together:

    profiles/<id>/documents/<essayId>.json
      meta        kind, scenario, wordTarget, timestamps
      working     the live TipTap draft — the only thing regular editing touches
      versions[]  one entry per reviewed text:
                  { vid, snapshot, textHash, wordCount, ranAt,
                    report: { issues, summaryL1, estimatedLevel, model, elapsedMs } }

Every version is self-contained — its text, word count, its own issues, summary,
level impression — so version history always renders fully, and a report never
floats over text it was not computed on. Re-running on an unchanged text
replaces that version's report and files nothing; changed text creates a new
version and files its issues once. Journal events carry `versionId`, so stats
attribute errors to versions and `seen N×` grows across them. Review-mode
presentation, the version list and compare affordances belong to ticket 06.

**Blocked before a run.** The essay's own **word target** gates feedback: chosen
when the essay starts — a level-recommended default or a custom value, range
50–2000 (words for Latin-script targets, characters for CJK). Recommendations:
CEFR A1–C2 60/80/100/150/200/250; HSK 1–6, 7–9 50/100/150/200/250/300/350;
JLPT N5–N1 80/120/160/200/250; TOPIK 1–6 100/150/200/250/300/350. The picker UI
belongs to the new-essay flow (ticket 06); ticket 03 consumes the stored target:
below it, no request, inline guard 先写满 N 个词再获取反馈。还差 M 个。 Drills
with an empty journal likewise never call: guard with 去写作. Blocked is not a
failure.

**Empty.** Feedback with 0 issues is a success: neutral 没有发现问题, a 0 个问题
slot, summary and level impression still shown, no marks, no green, no journal
events. Topics with 0 topics and drills with 0 exercises are neutral dead ends
offering 重试 (topics add 换一个) — the surface exists to yield content.

**Failures — seven kinds, reasons only.** network (local: 连不上本地服务。确认
Ollama 或 LM Studio 已经启动，再重试。 / remote: 连不上这个端点。检查网络，或
确认服务地址没有改。) · auth 密钥被拒绝（401）· rate 请求太频繁（429，retry
waits the stated seconds）· server 服务出错（5xx）· model 模型不可用（404）·
timeout 模型没有回应 · invalid/truncated 返回内容不完整，重试通常能解决。 Each
renders as a red `--feedback` headline plus one sentence plus one or two actions
(重试, or 检查连接 → 设置 › 模型与连接) — the same layout everywhere: no modal,
no toast-only error, no dead ends. The provider's raw response never reaches the
UI; it goes to the log. Retry is manual only, same snapshot; no automatic
retries, no silent repair pass. Offline is never pre-empted — every run is
attempted because local endpoints need no internet; there is no offline banner.

**Verification coupling.** Any successful run refreshes the connection's
`verifiedAt` — inference is stronger evidence than `/models`. Auth (401/403) and
model-not-found clear it; network, 429, 5xx, timeout and invalid output do not
touch it. Unverified never blocks a call (ticket 02). The rail dot and Settings
reflect the stamp.

**Logs.** Global, per the research: `userData/logs/llm-calls.jsonl` — one line
per run, 5 MB × 3 rename-rotated — plus `llm-errors.jsonl` (failures only,
2 MB × 2), the file a user can attach to a report. Fields: `schemaVersion, ts,
appVersion, profileId|null, surface, failureKind, endpointHost` (URL host only),
`model, httpStatus, providerMessage` (secret-redacted, whitespace-collapsed,
≤ 300 chars), `elapsedMs`. Keys, headers, bodies and prompts have no field —
unrepresentable means unleakable. One `O_APPEND` writer in the main process,
queued and non-fatal: a full disk drops the line and the call lives. No
time-based deletion; 清除日志 belongs to Settings (ticket 11). Deleting a profile
leaves log lines; the id simply stops appearing. The record type lives in
`src/main`, not `packages/shared`.

**Copy.** State and action labels: 等待批改 / Waiting · 批改中… / Reviewing… ·
已收到 N 个问题 / N issues so far · 正在生成题目… / Generating a topic… ·
正在出题… / Building exercises… · N 个问题 / N issues · 没有发现问题 / No
issues found · 已取消 / Cancelled · 批改失败 / Review failed · 获取反馈 / Get
feedback · 取消 / Cancel · 重试 / Retry · 重新批改 / Review again · 检查连接 /
Check connection · 回到写作 / Back to writing · 批改中 · 正文只读 / Reviewing ·
Text is read-only. Failure headlines and sentences: 连不上本地服务 / Local
server unreachable — 确认 Ollama 或 LM Studio 已经启动，再重试。 / Make sure
Ollama or LM Studio is running, then retry. · 连不上这个端点 / Endpoint
unreachable — 检查网络，或确认服务地址没有改。 / Check your network, or confirm
the service address. · 密钥被拒绝（401）/ Key rejected (401) — 这个服务不接受
当前密钥。去设置里更新密钥，回来重试。 / This service rejected the key. Update
it in Settings, then retry. · 请求太频繁（429）/ Rate limited (429) — 服务限制了
每分钟次数。等 N 秒再重试。 / The service limits requests per minute. Wait N
seconds and retry. · 服务出错（5xx）/ Server error (5xx) — 提供商暂时出错。稍等
一下再重试。 / The provider hit a temporary error. Wait a moment and retry. ·
模型不可用（404）/ Model unavailable (404) — 当前模型 ID 不在这个服务上。去设置
里换一个模型。 / This model ID is not on the service. Pick another in Settings.
· 模型没有回应 / No response — 45 秒内没有收到任何内容。服务或网络可能卡住了。 /
Nothing arrived within 45 seconds. The service or network may be stuck. ·
返回内容不完整 / Incomplete response — 模型这次没有按格式答完。重试通常能解决。 /
The model returned an invalid or truncated answer. Retrying usually fixes it.

**Presentation tokens.** Running = 2px hairline; failure = `--feedback` red
headline plus a 2px left rule, never a filled red panel — red inside the text
stays exclusively for issue marks; empty and blocked = the existing neutral
dashed block; no green anywhere. Every state is visible text in the slot, never
colour-only.

**Accessibility.** One polite live-region announcement per settle, failure, or
empty; nothing during streaming; no focus stealing; Esc stays reserved for
popovers.

**Per-surface application.** Studio feedback as above. Topics: the same frame in
the topic card region; 换一个 is a new run (new prompt — ticket 10 owns the
candidate display), 重试 reuses the snapshot; empty is the neutral dead end.
Drills: batch generation and any judging calls reuse the frame; an empty journal
is blocked, not an empty result. Drill exercise specifics wait for ticket 09.

**Post-map shared work.** `packages/shared`: a `RunState`/failure envelope (the
seven-kinds enum), IPC channels carrying run ids with abort, the essay file
schema above, `JournalEventSchema.versionId`, and the level→word-recommendation
table in `levels.ts`; `src/main`: the log writer and the abort wiring. No app
code changes during the map.

**Not decided here.** Review-mode and version-history presentation (ticket 06);
drill taxonomy and judging UI (09); topic candidates and reroll (10); Settings'
log row and escape hatches (11); the `estimatedLevel` display threshold (ticket
04's summary popover owns it).
