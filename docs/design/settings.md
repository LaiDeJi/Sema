# Settings

Source: [#12](https://github.com/LaiDeJi/Sema/issues/12). Cross-references: #2
(shell page header), #3 (onboarding and the shared provider form), #4 (logs and
call states), #9 (level suggestion and IPC).

## Scope

Settings is an in-app window over the current surface, not a rail destination.
It owns the active profile's name, level, UI language and writing scenarios; the
one app-level connection; and the call-log row. It does not own profile
switching or creation (the rail popover), the L1/target pair (fixed at
creation), profile deletion (not v1), updates, export/import, or document
settings (#12). Appearance (ADR-0008) is the one app-wide exception hosted in
the 当前档案 pane: the window hosts the row, while App and main own the
preference itself.

The window is a centered two-pane surface: a narrow section rail for
**当前档案 · 模型与连接 · 日志** and a scrollable content pane, with the sub
`语言、模型与连接 · 密钥存在系统钥匙串` and a quiet version footer. It has no
page-level primary action; profile preferences save inline, and the connection
form owns its own `保存连接 / 取消` (#2, #12). Escape, the backdrop, and the
close control all use the same unsaved-connection guard. All sections stay
mounted while the window is open so switching tabs cannot discard a connection
draft (#12).

The profile popover's `设置…` opens the window at 当前档案; the 模型与连接
section is the one home for connection editing. A failure's `检查连接` carries
the failure kind: 401 opens the form with the key field focused, 404 opens it
with the model field focused, other failures focus `测试连接`. The
window leaves the surface underneath mounted, so closing it returns to the
writing, review, or page state that was open (#12).

## 当前档案

Rows (#12):

| Row                                  | Settled behaviour                                                                                                                                                                                                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 名字                                 | Inline text, 1–24 characters, saved on blur/Enter. Updates the rail card and popover immediately.                                                                                                                                                                                           |
| 母语 / 练习语言                      | Read-only values, with `语言对在创建档案时确定。要换语言，请新建档案。` and a `＋新建档案…` link.                                                                                                                                                                                           |
| 方言                                 | Only for English, Portuguese, and German (ADR-0001): the curated list with the language's default preselected; absent means the default. See Copy.                                                                                                                                          |
| 目标水平 · HSK / JLPT / TOPIK / CEFR | The same popover as onboarding, code + descriptor, with the hint `你希望写到的水平。批改、范文、选题和专项练习都按它来；估算不会自动改动它。` under the picker.                                                                                                                             |
| 界面语言                             | The same list over every language, applied immediately, with `这个界面的翻译还没有完成，先显示英文。` when the selection has no copy.                                                                                                                                                       |
| 外观                                 | App-wide (ADR-0008), despite living in this pane: segmented 跟随系统 / 浅色 / 夜间， defaulting to 跟随系统； writes via `appearance:set`, paints immediately, and carries the hint `所有档案共用这个外观。` instead of the profile-only hint. A failed write restores the previous choice. |
| 练习题材                             | The six preset chips plus custom free-text chips; optional, nothing selected by default, hint `选题时用这些题材出题。可多选。`                                                                                                                                                              |

A quiet hint says `只影响这个档案。` (the Appearance row is the exception above,
with its own app-wide hint). Preferences write atomically on change;
there is no save button. On failure the old value stays and an inline
`--feedback` line appears. The goal level is the level the learner wants to
write at: changing it shapes new prompts/topics and practice-minimum
recommendations, never past reports; a feedback estimate never changes it.
Scenarios are stored as preset ids plus
custom text, so their labels follow the UI language and do not freeze at
creation; topics use them next time (#12). Changing the effective level,
written variety, or scenarios clears the saved Topics batch after a
confirmation; UI language and name changes leave it alone.

The `＋新建档案…` link opens #3's add-profile flow and returns to Settings when
finished (#3, #12).

## 模型与连接

One connection, app-level, shared by every profile; no list, no active pointer,
no per-profile copy. The summary reads dot · name · `已验证 / 未验证` · key
status, then model ID and effective endpoint (`resolvedBaseUrl ?? baseUrl`, with
the typed URL muted when they differ), then `更换 · 测试连接` (or `重试` when
unverified) · `高级选项` · `已设置` when any advanced field is set. The section
hint says `所有档案共用这个连接。` (#12).

`更换` replaces the summary with the onboarding form inline; `取消` restores the
saved summary; `保存连接` commits and collapses. Leaving Settings with unsaved
connection edits asks `放弃未保存的连接修改？` with `继续编辑 / 放弃` (#12).

While the form is open, a run-driven `connection:changed` never clobbers the
draft: the draft stays, a one-line notice
`连接已被一次运行更新 —— 继续编辑，或重新测试。` appears, and save re-probes
(#12).

The form fields are the onboarding fields: 预设, 显示名称, Base URL, API 密钥,
`获取模型列表`, the model picker / `手动填写模型 ID`, and `保存连接 / 取消`.
The probe, presets, origin-scoped key rules, and 已验证/未验证 behaviour are
specified in [onboarding-profiles.md](onboarding-profiles.md); Settings reuses
that form. Settings adds (#12):

- Beside the model, Settings adds a `推理强度 / Reasoning effort` picker. It
  writes the app-wide default into the connection's
  `providerOptions.reasoningEffort`, so every surface inherits it. The ids
  resolve with connection context (ADR-0009): efforts the `/models` probe
  explicitly reported for the exact model first; then the bundled models.dev
  snapshot (generated at release time by `scripts/sync-model-efforts.ts`,
  never fetched at runtime) matched by the provider derived from the
  connection's base URL; then an unambiguous canonical or bare model-id
  match; then Low / Medium / High for unknown ids. Conflicting snapshot
  entries fall back rather than guess. Declared `none` (无 / None) is
  offered where a model declares it and the `default` sentinel never is;
  known non-reasoning and toggle/budget-only models hide the picker;
  provider-defined ids are carried verbatim and `服务商默认 / Provider default`
  is the empty choice. Switching models drops an effort the new model does
  not declare, judged by the same resolution.
- Save stores the non-secret `/models` result with the connection, including
  any endpoint-reported effort ids the same probe explicitly stated
  (`modelCatalog.efforts`, bounded and sanitized; absent effort lists are
  unknown, never inferred from a boolean `reasoning` flag). Reopening
  Settings or the app hydrates the form's picker from it, so `获取模型列表`
  is a refresh, not a requirement; manual model-ID entry stays available.
  A fresh probe wins for efforts exactly as for models — its silence
  replaces an older reported map — and Settings' forced refresh on open is
  how saved efforts stay current.
- A connection saved before either field existed is upgraded on read: main
  writes one non-secret `credentialVersion` through the ordinary atomic record
  path, drops any catalog that predates the token, and then lazily probes with
  the stored key when Settings' provider form is opened. That probe persists
  only the catalog, never the key; a failure writes
  nothing, so the next open retries and `获取模型列表` stays the manual refresh.
- The cache is valid only for the exact endpoint (`baseUrl` and
  `resolvedBaseUrl`), credential generation, headers, requestBody,
  providerOptions, and quirks it was fetched with. A change to any of those
  drops or replaces it; a name, model-ID, or verification-stamp change keeps
  it. Switching to another connection never shows the previous connection's
  list. The generation token is non-secret and changes with the stored secret,
  so no key-derived data enters `connections.json`.
- A fresh probe wins over an older one: editing the endpoint, key, or advanced
  data invalidates an in-flight result before it can land in the form.

- Save is blocked by a bad scheme/path, a missing key on a remote origin,
  invalid advanced data, or a missing model after a failed probe. It is never
  blocked by reachability.
- A missing model makes save run the probe; success fills the first model and
  saves `已验证`; 401, unreachable, or an empty list opens the manual model
  field, where an ID can be typed and saved `未验证`.
- With a model chosen, save is instant; a 401 or network failure still saves
  `未验证`.
- The save note says
  `保存后，下一次批改生效；正在进行的批改不受影响。`
- The unverified note says
  `连接已保存，但还没验证通过；批改可能失败。` (the onboarding form adds
  `可以稍后在设置里重试。`).

## Origin, key, verification

- The key is write-only, stored in a safeStorage-encrypted app-level store under
  `connection:<credentialId>`; it is never returned and never in
  `connections.json` (#12).
- Key state derives from the draft's origin (`scheme + host + port`, default
  ports normalized) against the saved record: same origin →
  `已保存 · 留空沿用`; different origin → `端点已更改 · 请重新填写` and
  `旧端点的密钥不会发送到新地址。`; returning to the saved origin before
  saving restores the saved state (#12).
- A remote origin requires a key; localhost / 127.0.0.1 / 0.0.0.0 / ::1 may run
  keyless (#12).
- A scheme/host/port change starts a new credential scope: write the new secret
  under a new `credentialId`, commit the record, then delete the old secret; if
  the commit fails, delete the new secret and keep the old record/key.
  Same-origin key rotation keeps the `credentialId` and replaces the secret.
  `credentialId` is generated by main, never from the URL, and never supplied by
  the renderer (#3, #12). The id is origin-scoped, not generated once per
  connection.
- If safeStorage is unavailable — including Linux's `basic_text` backend — a
  remote key cannot be saved; there is no plaintext fallback. A missing secret
  shows `密钥缺失` and opens the form at the key field; a remote keyless
  connection is not allowed (#12).
- `verifiedAt` is the last successful evidence: a `/models` probe returning at
  least one model, or a successful run. Save persists the stamp; it never
  invents one. A change to base URL, key, model, headers, requestBody,
  providerOptions, or quirks clears it; a name-only change keeps it. 401/403 and
  model-not-found clear it; network, 429, 5xx, timeout, and invalid output leave
  it (#4, #12).
- `测试连接` / `重试` re-probes the saved record, updates `resolvedBaseUrl` when
  the `/v1` alternate answered, stamps on a non-empty success, and clears on
  auth/not-found. An empty 200 is not a stamp and shows
  `端点没有返回模型。手动填写模型 ID。` There are no background probes. The Settings
  summary reflects the stored stamp; the rail foot carries only the profile
  (#12).

## Every profile, at once

The connection is read live; saving applies to every profile's next run. A run
snapshots the record and key at start; a retry is a new run and reads the
current record; an in-flight run is never retargeted. The save note says
`保存后，下一次批改生效；正在进行的批改不受影响。` Old reports keep their
`model`, so provenance survives a change. Changing the model can change future
category wording; old journal events are untouched. The report's model field is
not rewritten (#12). The flat version carries `model` and `elapsedMs`, so
provenance survives a connection change (#9, #12).

## 高级选项

Onboarding keeps no advanced controls; a quirky endpoint can be saved unverified
there and repaired in Settings. Settings adds one collapsed disclosure inside
the form, marked `已设置` when any field is non-empty (#12).

- **请求头** — a name/value row editor, sent on the `/models` probe and
  inference. Names must be HTTP tokens; values cannot contain CR/LF; duplicates
  are rejected case-insensitively; auth/transport headers (`authorization`,
  `proxy-authorization`, `x-api-key`, `api-key`, `content-type`,
  `content-length`, `host`) are rejected with a pointer to the API-key field
  (#12).
- **请求体附加字段** — a JSON object shallow-merged into inference requests;
  `model`, `messages`, `stream`, `response_format`, `tools`, and `tool_choice`
  are reserved (#12).
- **providerOptions** — a JSON object passed as the inner object under the
  connection's provider key (#12).
- **兼容性** — one selector: `默认 / 仅 JSON 对象 / 不支持 response_format`;
  it names code in `src/main` and is applied last, replacing or removing
  `response_format` (#12).
- Invalid JSON or a reserved key/header blocks save with an inline error and
  focuses the first bad field; empty rows/fields are absent. `清除高级选项`
  resets the four fields in the draft (#12).
- Advanced data is non-secret by contract: the API key has exactly one home, and
  no `{{apiKey}}` header template exists in v1. The record stores the four
  fields as plain data; `transformRequestBody` is gone. AGENTS.md's Provider
  model line is edited post-map to "`headers` and `requestBody` as data,
  `providerOptions` as data, and `quirks` naming code in `src/main`." This task
  does not edit AGENTS.md (#12).
- Presets may declare headers the endpoint requires on every inference call
  (`requestHeaders` on the preset row; OpenCode Go's `x-opencode-session` is the
  first case). Main materializes them per run from the URL-derived preset: a
  `literal` value is fixed text, a `run-session` value is that run's own id,
  which is never stored, logged, or sent to the renderer. A header the
  connection already sets wins, matching names case-insensitively. The same
  headers are sent on the `/models` probe (with a fresh probe-only session id),
  so a fresh preset connection works from its key alone and never needs
  高级选项. Probe evidence fingerprints only user-set headers; the generated
  session id is never stored, logged, or sent to the renderer.

## 日志

Inherited from #4 (#12):

- The section shows `llm-calls.jsonl` (5 MB × 3) and `llm-errors.jsonl`
  (2 MB × 2), their total size, `打开文件夹`, and `清除日志` with an inline
  confirm (`清除全部日志？不能恢复。`). Copy:
  `日志只在本机，不会上传。`
- Clearing is global and goes through the log writer, which deletes the active
  and rotated segments and reopens its handles; it never truncates under an open
  append handle.
- A failed probe writes one error line with `surface: 'settings'`, the failure
  kind, `endpointHost`, status, and a redacted message; a successful probe
  writes nothing.
- No headers, bodies, prompts, or advanced data are logged. Logs survive
  profile deletion; a deleted profile's id simply stops appearing.

## Data and schema

`userData/connections.json` is
`{ schemaVersion: 1, connection: ConnectionRecord | null }` — one record, no
array, no `activeId`, no per-profile pointer (#12).

`ConnectionRecord` is `name` (1–24), normalized `baseUrl`, `resolvedBaseUrl`
(nullable), `modelId`, `credentialId`, an optional non-secret
`credentialVersion`, `verifiedAt` (nullable), an optional non-secret
`modelCatalog` (`models`, an optional bounded `efforts` map of
endpoint-reported effort ids per model, + the opaque `evidence` that
validated them), and
optional `headers`, `requestBody`, `providerOptions`, `quirks`. It
has no `apiKey`, `hasKey`, `modelLabel`, `presetId`, or `lastError`; `hasKey`
is derived, the preset is derived from the base URL, and the connection
`name` + `modelId` are the display strings. `ConnectionView` adds `requiresKey`,
`hasKey`, `verified`, forwards the non-secret `credentialVersion`, and exposes
only a validated `modelCatalog.models` (and its `efforts`, when the catalog
is current);
`ConnectionDraft` may carry a write-only `apiKey`, a fresh `models` list with
its `modelEfforts`, and
no `credentialId`/`verifiedAt`/`resolvedBaseUrl`. The provider factory uses
`resolvedBaseUrl ?? baseUrl`. The file is written atomically; the secret lives
only in the safeStorage-encrypted store. The loader drops unknown keys with a
warning, copies a corrupt file to `connections.json.bak`, and treats it as no
connection (#12).

`ProfileSettings.provider` is deleted; profile settings gain `schemaVersion`;
`level` becomes `{ framework, level }`; `scenarios` becomes a discriminated
union of preset ids and custom text; `uiLanguage` becomes a BCP-47 string
(shipped copy `en` + `zh-CN`; other values fall back to English). Pre-release,
no data migration; a stale `provider` key is ignored with a warning (#12).
AGENTS.md's data layout drops "provider config" from
`profiles/<id>/settings.json` and adds `connections.json`; the Provider model
line changes `transformRequestBody` to `requestBody` + `quirks`. These are
post-map edits and are not applied here (#12).

The record has no `modelLabel`; the connection display is `name` + `modelId`
(#3, #12).

## IPC

- `connection:get` → `ConnectionView` (#12).
- `connection:probe` `{ baseUrl, apiKey?, useStoredKey?, headers? }` →
  `ProbeResult` (no write; an `ok` result may carry explicitly reported
  per-model `efforts`) (#12).
- `connection:save` `ConnectionDraft` → `ConnectionView` (#12); a fresh
  `models` list is stored with the record under the save's evidence, with
  its `modelEfforts` sanitized to those models.
- `connection:cacheModels` `{ baseUrl, credentialVersion, models, modelEfforts? }` →
  `ConnectionView | null`: a typed stale-safe catalog write for a caller that
  already holds a fresh `/models` result. The footer and Settings lazy path use
  `connection:ensureCatalog`; this channel keeps that lower-level write
  available. Main verifies that `baseUrl` and the credential generation still
  match the saved record; a stale endpoint or previous key generation is a
  no-op. It never stamps `verifiedAt`; it broadcasts the updated view so a
  later Settings open hydrates, while an open form ignores a catalog-only
  change and keeps its draft.
- `connection:ensureCatalog` → `{ connection, probe } | null`: the lazy upgrade
  probe. Main upgrades a legacy record, reuses a current catalog without a
  network call, otherwise probes with the stored key and saves the non-secret
  list. A failed probe returns its result without writing anything.
- `connection:verify` → `{ connection, probe }` (uses the saved record/key,
  writes the stamp) (#12).
- `connection:changed` is a main→renderer event carrying `ConnectionView` (#12).
- `profile:update` is the one partial-update channel. Its payload is
  `{ name?, uiLanguage?, level?, scenarios?, targetVariety? }` (#12, ADR-0001);
  level apply/undo and the `levelSuggestionDismissal` payload
  `{ at, framework, level }` write through it (#9). `targetVariety: null` resets
  to the language's default variety. It rejects L1/target/provider.
- `appearance:set` → `Appearance` (ADR-0008). Main persists the app-wide choice
  on the `profiles.json` record and applies it to native chrome; the renderer
  paints from the resolved return. `profiles:list` carries the current choice.
- `logs:info`, `logs:clear`, `logs:openFolder` cover the log row (#12).

The settings window composes the #3 profile read with `connection:get` and
`logs:info`; there is no bespoke `settings:get`. Main owns normalization, origin
comparison, `credentialId`, secret reads/writes, file writes, and the probe; the
renderer never passes a `credentialId` and never sees the key. The key crosses
the bridge only on probe/save, is cleared from the field after the call, and is
never logged. Typed errors carry a field and a message key; probe kinds are
`auth`, `not-found`, `unreachable`, `timeout`, `invalid-url`, `missing-key`,
`http`. `connection:changed` keeps the rail dot and Settings in sync after
run-driven stamps (#12).

`profile:update` is the single partial-update channel; there is no separate
`profiles:updateLevel` channel (#9, #12).

## Copy

| Key              | zh                                                                         | en                                                                                                              |
| ---------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Page title / sub | 设置 · 语言、模型与连接 · 密钥存在系统钥匙串                               | Settings · Languages, model and connection · keys stay in the system keychain                                   |
| Sections         | 当前档案 · 模型与连接 · 日志                                               | This profile · Model & connection · Logs                                                                        |
| Sharing          | 所有档案共用这个连接。                                                     | Every profile uses this connection.                                                                             |
| Save effect      | 保存后，下一次批改生效；正在进行的批改不受影响。                           | Applies to the next review; a review already running is unaffected.                                             |
| States           | 已验证 / 未验证                                                            | Verified / Unverified                                                                                           |
| Unverified note  | 连接已保存，但还没验证通过；批改可能失败。                                 | Saved but not verified; feedback may fail.                                                                      |
| Actions          | 重试 · 测试连接 · 更换 · 保存连接 · 取消                                   | Retry · Test connection · Change · Save connection · Cancel                                                     |
| Key states       | 密钥已保存 · 无需密钥 · 密钥缺失                                           | Key saved · No key needed · Key missing                                                                         |
| Key placeholder  | 已保存 · 留空沿用                                                          | Saved · leave blank to keep                                                                                     |
| Origin change    | 端点已更改 · 请重新填写                                                    | Endpoint changed · enter the key again                                                                          |
| Origin hint      | 旧端点的密钥不会发送到新地址。                                             | The previous endpoint’s key is never sent to the new address.                                                   |
| Advanced         | 高级选项 · 请求头 · 请求体附加字段 · 兼容性                                | Advanced · Headers · Extra request body fields · Compatibility                                                  |
| Quirks           | 默认 · 仅 JSON 对象 · 不支持 response_format                               | Default · JSON object only · No response_format                                                                 |
| JSON error       | 这段不是合法的 JSON 对象。                                                 | This is not a valid JSON object.                                                                                |
| Reserved         | 不能覆盖 {key}；它由应用控制。                                             | {key} is controlled by the app.                                                                                 |
| Profile hint     | 只影响这个档案。                                                           | Affects this profile only.                                                                                      |
| Language pair    | 语言对在创建档案时确定。要换语言，请新建档案。                             | The language pair is fixed at creation; create a new profile to change it.                                      |
| Variety          | 方言 · {{language}}                                                        | Dialect · {{language}}                                                                                          |
| Variety hint     | 用于反馈和生成题目；级别、练习和统计仍按 {{language}} 计算。               | Used in feedback and generated topics; levels, drills and stats stay keyed to {{language}}.                     |
| Goal level       | 目标水平 · {{framework}}                                                   | Goal level · {{framework}}                                                                                      |
| Goal level hint  | 你希望写到的水平。批改、范文、选题和专项练习都按它来；估算不会自动改动它。 | The level you want to write at. Feedback, model texts, topics, and drills follow it. Estimates never change it. |
| Scenarios hint   | 选题时用这些题材出题。可多选。                                             | Topics draw on these scenarios. Pick any.                                                                       |
| Topics erase     | 更改级别、方言或写作题材会清除已保存的选题建议；写作和练习文档不受影响。   | Changing level, dialect, or scenarios clears saved Topics suggestions; writing and practice documents stay.     |
| UI fallback      | 这个界面的翻译还没有完成，先显示英文。                                     | This interface isn’t translated yet, so it shows in English for now.                                            |
| Appearance       | 外观 · 跟随系统 / 浅色 / 夜间（所有档案共用这个外观。）                    | Appearance · System / Light / Night (Every profile uses this appearance.)                                       |
| Effort `none`    | 无                                                                         | None                                                                                                            |
| Logs             | 调用日志 · 打开文件夹 · 清除日志 · 清除全部日志？不能恢复。                | Call logs · Open folder · Clear logs · Clear all logs? This cannot be undone.                                   |
| Logs hint        | 日志只在本机，不会上传。                                                   | Logs stay on this machine and are never uploaded.                                                               |
| Footer           | 全部数据保存在这台电脑上。                                                 | Everything stays on this computer.                                                                              |

Connection update notice: `连接已被一次运行更新 —— 继续编辑，或重新测试。`
(English in the per-surface copy pass.)

## Post-map shared work

`packages/shared`: `connection.ts` (record/file/draft/quirk schemas), `ipc.ts`
(channels and payloads), `profile.ts` (remove `provider`; level/scenarios/
uiLanguage changes; `schemaVersion`), `presets.ts` (existing
`{ id, name, baseUrl, docsUrl }` constants), `levels.ts` (framework catalog),
`scenarios.ts` (six preset entries with zh/en labels). `src/main`: connection
store, secret store, probe, quirk lookup, provider factory (uses
`resolvedBaseUrl ?? baseUrl`), profile settings writer, log writer clear,
`connection:changed` emitter. `src/renderer`: Settings window, shared provider
form with an `advanced` prop, profile preference controls, deep-link handling.
`AGENTS.md`: data layout and Provider model edits. `docs/design/settings.md`:
this file. Vitest contract tests cover the schemas, origin comparison,
header/body reserved-key validation, and probe-result mapping. No app code
changes during the map (#12).

## Not decided here

From #12: profile deletion (if it comes, it lives in Settings below a divider;
the destructive flow is its own design); update
checks/About beyond a version line; export/import/backup and a data-folder link;
a saved-connections shelf or per-profile providers (post-v1); changing L1/target
after creation (new profile); an http-to-remote warning (the settled form
accepts http/https; if added, it belongs to the shared form); the studio's
no-connection blocked state (#4's call-states policy); topic/drill/journal
internals; provider preset catalogs, remote model metadata, fallback chains, and
multi-wire adapters. This file does not reopen them. (Remote model metadata
for efforts only was settled separately by ADR-0009: a bundled release-time
snapshot plus probe-reported efforts, no runtime catalog fetch.)

Still unspecified on this surface:

- the exact per-field error copy for profile preferences (only the old-value
  - `--feedback` rule is stated);
- whether a failed `connection:verify` writes an error log line like a failed
  probe; #12 says a failed probe writes one, not `verify`.

## Coherence notes

- **Superseded:** Settings is no longer a rail page or page-header surface; it
  is an in-app window over the current surface. Its preferences still auto-save
  inline and the connection form owns `保存连接` (#12).
- **Resolved at assembly:** the connection record has no `modelLabel`; the
  display is `name` + `modelId` (#3, #12).
- **Resolved at assembly:** `credentialId` is origin-scoped, with a new id per
  scheme/host/port change and the same id for same-origin rotation (#3, #12).
- **Resolved at assembly:** `profile:update` is the one partial-update channel;
  there is no separate level-write channel (#9, #12).
- **Settled after assembly:** `＋新建档案…` returns to Settings; a mid-edit
  `connection:changed` keeps the draft with a notice and save re-probes; the
  dismissal payload is `{ at, framework, level }` (#12).
- **Refinement, not conflict:** #3 says save is blocked only by a bad
  scheme/path or a missing key; #12 adds invalid advanced data and a missing
  model after a failed probe for the Settings form. The onboarding form has no
  advanced controls.
