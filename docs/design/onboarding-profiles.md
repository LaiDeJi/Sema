# Onboarding and profiles

Source: [#3](https://github.com/LaiDeJi/Sema/issues/3). Cross-references: #2
(shell and popover placement), #4 (call states), #7 (studio empty state), #11
(topics), #12 (Settings and the shared provider form's advanced options).

## Scope

Onboarding is a pre-shell state: no rail, no document bar. It creates the first
profile and the one app-level model connection. It also owns add-profile,
profile defaults, the framework-scoped level picker, optional writing
scenarios, and the profile popover that switches profiles. The provider form is
designed once here and reused by Settings (#3, #12); Settings' advanced options
and connection editing are in [settings.md](settings.md).

## First run: two screens

One 480px column centred on `--surface-desk`; horizontal brand lockup 96px
wide; page title 25px/500; sub 12.5px `--text-3`. There is no rail and no
document bar (#3).

1. **先连接模型** — the gate. Nothing in Sema works without a model, so screen 1
   precedes the profile and has no skip (#3). It carries a compact 界面语言
   picker in the top-right, using the same popover list over every language; the
   profile's own 界面语言 takes over at handoff (#3). It ends with
   `保存连接` → a saved summary row + `下一步` (#3).
2. **先建一个档案** — a two-step indicator reads `1 模型 → 2 档案` (#3). Its
   `返回` goes back to screen 1's summary; the connection stays saved (#3). It
   ends with `开始写作` and the note
   `之后可以随时在设置里修改。` (#3).

`下一步` and `返回` open their screen at the top. Saving or cancelling the
connection scrolls the summary back into view (#3).

The add-profile entry point, **＋ 新建档案…** in Settings › 当前档案, skips
screen 1 entirely: it reuses screen 2's column with the title `再建一个档案`
and a `← 返回写作` link, then returns to Settings with the new profile active
(#3, #12). It shows no provider UI, and 开始写作 never checks the connection
there (#3).

## Pickers

Every picker in the flow is one component: a field button that opens a popover
list of rows (label, optional secondary line, ✓). It is used for 母语,
练习语言, 方言 (only where the language has curated varieties — ADR-0001),
界面语言, 目标水平, and the provider form's 预设 and 模型. Only the two
language lists carry a search box (#3).

The 母语 and 练习语言 pickers draw from the seven-row typography catalog in
[typography.md](typography.md). There is no "other" escape hatch in v1; a script
enters the catalog only when typography settles its stack (#3, #8). Arabic and
Hebrew are L1-display entries, so 母语 offers them but 练习语言 does not:
target RTL prose is out of v1 (#8).

Between the two pickers sits a circular swap button on their seam; when the pair
stacks under 560px it sits centered between them instead. It exchanges 母语 and
练习语言 and resets 目标水平 to the new practice language's middle band, the same
rule as changing 练习语言 by hand. When the current 母语 cannot be a practice
language, the button is disabled and its title carries
`{{language}}暂不支持作为练习语言。` with the endonym filled in — legality comes
from the script catalog, never a hard-coded language list (#35).

The 界面语言 list offers every profile language, and every row is selectable.
Copy resolves to 简体中文 for `zh-hans` and to English for every other locale
until its own copy ships; while the selection runs on the fallback, the hint
`这个界面的翻译还没有完成，先显示英文。` appears under the header on screen 1
and under the field on screen 2. The choice re-renders the whole onboarding
immediately; it is profile data and is applied at handoff. Adding a
translation later is a copy-only change (#3, #12).

## Profile fields and defaults

| Field    | Settled behaviour                                                                                                                                                                                                                                                                         |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 档案名字 | Required; trim; 1–24 characters (#3, #12).                                                                                                                                                                                                                                                |
| 母语     | Searchable picker over endonyms, with the English name as a secondary line. 简体中文 and 繁體中文 are separate entries; both use HSK (#3).                                                                                                                                                |
| 练习语言 | Same picker. Each picker disables the row already chosen in the other field, carrying a 母语 or 练习语言 pill, so the two can never match; the submit check remains a backstop (#3).                                                                                                      |
| 方言     | Appears only for English, Portuguese, and German (ADR-0001), between 练习语言 and 界面语言: the curated variety rows, the language's default preselected. Changing 练习语言 (or swapping) returns to the new language's default; nothing is stored until a non-default variety is chosen. |
| 界面语言 | Same popover list over every language; every row selectable; fallback behaviour above (#3).                                                                                                                                                                                               |
| 外观     | App-wide Appearance segmented choice 跟随系统 / 浅色 / 夜间 (ADR-0008), between 界面语言 and 目标水平. Not a draft field: it writes immediately via `appearance:set` and paints live, with the hint `所有档案共用这个外观。`. Shown in both first-run and add-profile forms.              |
| 目标水平 | Framework-scoped goal level, with the hint `你希望写到的水平。批改、范文、选题和专项练习都按它来；估算不会自动改动它。`; see below (#3).                                                                                                                                                  |
| 练习题材 | Optional; six preset chips — 日常记叙, 工作邮件, 观点议论, 旅行随笔, 故事创作, 图表描述 — plus custom free-text chips (Enter adds, × removes). Nothing is selected by default (#3, #12).                                                                                                  |

Editable defaults (#3):

- 母语 from the OS locale when supported, else 简体中文.
- 练习语言 English unless 母语 is English, then 简体中文.
- 界面语言 `zh-CN` when 母语 is Chinese, else `en`.
- 外观 跟随系统 unless a choice was already saved app-wide (ADR-0008).

**Level scales.** The goal level is scoped to the target language's scale: HSK 3.0 (1–6
plus the combined 7–9 band) for both Chinese variants, JLPT N5–N1 for Japanese,
TOPIK 1–6 for Korean, and CEFR A1–C2 as the fallback for every other target
(English included). The field label names the scale, e.g. `目标水平 · HSK`
(`Goal level · {{framework}}` in English), with the hint
`你希望写到的水平。批改、范文、选题和专项练习都按它来；估算不会自动改动它。`
under the picker. Switching
练习语言 resets the goal level to that scale's middle band: HSK 5, N3, TOPIK 3, B1.
The goal level is the level the learner wants to write at and is never overridden by estimates.
The profile stores framework + level (e.g. `{ hsk, '4' }`); descriptors live in
the catalog, not in `settings.json` (#3).

## Validation

Profile errors appear only after `开始写作`, inline under the field in 11px
`--feedback`. The first invalid field is focused and scrolled into view. The
CTA is never disabled. Copy (#3):

- `写一个名字，1–24 个字。`
- `母语和练习语言不能相同。`

The failing field gets `aria-invalid`; submit makes an `aria-live`
announcement. The profile is not written until `开始写作` succeeds. Screen 1
cannot be passed until `保存连接` succeeds (#3).

## Provider form (screen 1; reused by Settings)

### One app-level connection

One app-level connection serves every profile. Creating a profile never asks
for it again. It lives outside the profile files: `userData/connections.json` holds
one entry — display name, base URL, resolved base URL, model ID, credential id,
verification stamp, never a secret — and the key sits in `safeStorage` under
`connection:<credentialId>` (#3, #12). `模型与连接…` opens Settings; a change
there applies to every profile at once (#3).

### Fields and presets

The form has 预设, 显示名称, Base URL, API 密钥, `获取模型列表`, a searchable
model picker or `手动填写模型 ID`, and `保存连接 / 取消` (#3, #12). Presets are
constants carrying a name, service root, docs link, and headers the endpoint
requires — no models, no catalog (#3, #12). The curated set lives in
`packages/shared/src/presets.ts`: OpenAI-compatible, API-key services plus
keyless local runtimes, with separate rows where a region or service plan has a
different service root (for example Zhipu versus Z.AI, and China versus
international Qwen and Kimi). OAuth-only providers, native wire protocols, and
resellers stay out. Presets fill 显示名称 and Base URL; the URL is hidden for
cloud rows and exposed only for local, Custom, or an explicit proxy draft (#3).

### The probe

`获取模型列表` is the only connection test (#3):

- Trim and strip trailing slashes; reject a path ending in `/models` or
  `/chat/completions` with `Base URL 应该是服务根地址…` (#3).
- `GET {base}/models` with the key, preset-required headers, and an 8 s
  timeout. Query parameters stay in place. On a 404, retry the other `/v1`
  form once: append `/v1` to a service root, or strip a typed `/v1`. When the
  alternate answers, show `实际端点：…` and keep `resolvedBaseUrl` in the saved
  record (#3).
- Success: `✓ N 个模型 · 已验证` and a searchable model picker with the first
  plausible chat model preselected; embedding, speech, image, and moderation
  entries are skipped when a text model is available. The non-secret list is
  saved with the connection when the form saves, so this picker needs
  `获取模型列表` only as a refresh. A connection saved before the catalog
  existed is backfilled on the first Settings-form open, using its stored key,
  and that failure stays retryable. 401/403:
  `密钥被拒绝（401）。…`. Network: `连不上这个端点。…`. Empty list:
  `端点没有返回模型。手动填写模型 ID。` The button becomes `重试` (#3).
- The model list is a suggestion only: `modelId` is free text, and the manual
  field stays available (#3).
- A preset is derived from the typed URL. Both `/v1` forms of a preset root
  identify the same cloud row, so a probe never turns a built-in provider into a
  visible custom endpoint; a proxy host stays Custom.

### Key handling

A key is required unless the host is local (`localhost`, `127.0.0.1`,
`0.0.0.0`; #12 adds `::1`). `API 密钥` is a password field, write-only: the hint
says `只写入系统钥匙串。` After saving, the field is empty with
`已保存 · 留空沿用` (#3).

The credential is bound to the origin (scheme + host + port). Editing across
origins clears the stored-key state; the placeholder becomes
`端点已更改 · 请重新填写` and the hint says
`旧端点的密钥不会发送到新地址。` The old secret is never sent to the new
origin. Editing within the same origin keeps the key (#3, #12). The record has
no `apiKey` field, so a key cannot be represented in the profile (#3).

### Saving

`保存连接` is never blocked by reachability — only a bad scheme/path or a
missing key stop it (#3). A missing 模型 makes save run the probe itself:
success fills the first model and saves `已验证` in the same click, so a
default provider needs only a key. A 401, an unreachable endpoint, or an empty
list opens the manual model field (focused), where an ID can be typed and saved
`未验证`. With a model already chosen, save is instant; a 401 or network
failure still saves, marked `未验证`. The manual field also appears whenever a
model error renders, so no error state is a dead end (#3).

The form then collapses to the summary row: dot · 显示名称 · model ID ·
`已验证 / 未验证` · `密钥已保存 / 无需密钥` · `更换`, plus the saved note and,
when applicable, `实际端点`, followed by `下一步` (#3). `未验证` reads
`连接已保存，但还没验证通过；批改可能失败。可以稍后在设置里重试。`
`更换` reopens the form prefilled; `取消` restores the last saved snapshot;
editing any field marks the connection unsaved and drops back to the form, so
`下一步` is unavailable until `保存连接` succeeds again (#3).

**Verification.** `verifiedAt` is the last successful evidence: a `/models`
probe returning at least one model, or a successful run (#4, #12). Unverified
never blocks a call (#3, #4). #4 clears the stamp on auth (401/403) and
model-not-found; network, 429, 5xx, timeout, and invalid output leave it. #12
also clears it on a change to base URL, key, model, headers, requestBody,
providerOptions, or quirks; a name-only change keeps it. The rail dot and
Settings reflect the stamp (#4, #12).

**Advanced options.** Onboarding keeps no advanced controls; a quirky endpoint
can be saved unverified here and repaired in Settings (#3, #12). Settings adds
the collapsed 高级选项 disclosure; see [settings.md](settings.md).

## Handoff

`开始写作` validates the profile, appends it, and opens the rail shell on 写作
with the empty first-document state (`开始第一篇 · 新建文档 · 去选题`) and the
one-time toast `档案已保存 · 全部保存在本机` (#3). The connection is already
saved and may be `未验证`; screen 1 said feedback may fail, and #4 owns the call
state. There is no skip on screen 1: feedback needs a model (#3). The prototype
auto-opens the profile popover on arrival for review only; production does not
(#3).

## Profile popover

The rail's foot card opens an anchored popover (#2, #3):

- the profile list: avatar disc, name, `L1 → L2 · level`, a check on the active
  one;
- a divider;
- **设置…** — opens the Settings window at 当前档案.

Switching happens here only and swaps the active profile together with its UI
language (#3). New-profile creation lives in Settings › 当前档案; model and
connection editing lives in Settings › 模型与连接, because the connection is
app-level and a change applies to every profile (#12). Profile deletion is not
part of the v1 popover; if it is added later it belongs to Settings (#3, #12).

## Data and contract implications

Post-map work, as written in #3 and #12:

- `connections.json` is
  `{ schemaVersion: 1, connection: ConnectionRecord | null }` — one record, no
  array, no `activeId`, no per-profile pointer (#12).
- `ConnectionRecord` carries `name` (1–24), normalized `baseUrl`,
  `resolvedBaseUrl` (nullable), `modelId`, `credentialId`, an optional
  non-secret `credentialVersion`, `verifiedAt` (nullable), an optional
  non-secret `modelCatalog` (`models` + opaque `evidence`), and optional
  `headers`, `requestBody`, `providerOptions`, `quirks` (#3, #12). It has no `apiKey`, `hasKey`, `modelLabel`, `presetId`, or
  `lastError`; `hasKey` is derived, the preset is derived from the base URL,
  and the connection `name` + `modelId` are the display strings (#3, #12).
- `credentialId` is origin-scoped. A scheme/host/port change writes the new
  secret under a new `credentialId`, commits the record, then deletes the old
  secret; same-origin key rotation keeps the id (#3, #12).
- The key is stored only in `safeStorage` under `connection:<credentialId>`;
  the secret is never returned to the renderer and never in
  `connections.json` (#3, #12). If `safeStorage` is unavailable — including
  Linux's `basic_text` backend — a remote key cannot be saved; there is no
  plaintext fallback (#12).
- Presets become `packages/shared` constants `{ id, name, baseUrl, docsUrl }`,
  no models (#3, #12). App-level settings get `schemaVersion`; the loader drops
  unknown keys with recorded warnings instead of failing (#3, #12).
- `ProfileSettingsSchema.level` and `FeedbackSchema.estimatedLevel` become
  framework-scoped (e.g. `{ framework, level }` and an estimate that names its
  framework); the level catalog belongs in `packages/shared/src/levels.ts`
  with framework id, target languages, and level codes with zh + en labels and
  descriptors (#3, #9). `ProfileSettings.provider` is deleted; profile settings
  gain `schemaVersion`; `scenarios` become a discriminated union of preset ids
  and custom text; `uiLanguage` becomes a BCP-47 string with shipped copy
  `en` + `zh-CN`, other values falling back to English (#12).
- AGENTS.md's data layout moves "provider config" out of
  `profiles/<id>/settings.json`; the provider line replaces
  `transformRequestBody` with `requestBody` + `quirks` naming code in
  `src/main`. These are post-map edits to AGENTS.md and are **not** applied by
  this task (#3, #12).

No service catalog, refresh host, fallback chains, `key_cmd`, or multi-wire
adapters (#3).

## Copy

Settled Chinese copy is quoted throughout. English copy is written during
implementation; `en` is the fallback language. The provider form's English
strings are settled where #3 or #12 quotes them.

## Not decided here

From #3, deferred and now specified elsewhere: Settings' provider editing and
escape hatches (#12), topic generation (#11), and the studio's empty-state
internals beyond the handoff placeholder (#7). This file does not reopen them.

Still unspecified on this surface:

- profile deletion (not v1; if added, Settings) (#3, #12);
- first run when `connections.json` already has a connection but no profile
  exists (e.g. a partial reset): whether screen 1 is shown again is not stated;
- avatar initials generation for a profile name (only "initials" is stated).

## Coherence notes

- #2's onboarding placeholder is superseded by #3's two-screen flow; #2
  explicitly defers onboarding fields and validation.
- **Resolved at assembly:** the connection record has no `modelLabel`; the
  display is `name` + `modelId`. `credentialId` is origin-scoped: a new id per
  scheme/host/port change, kept for same-origin rotation (#3, #12).
- **Settled after assembly:** the 母语/练习语言 pickers use only the seven
  typography-supported script rows, with no "other" escape hatch; Arabic and
  Hebrew remain L1-display only (#3, #8). The Settings `＋新建档案…` link opens
  this add-profile flow and returns to Settings (#12).
- **Refinement, not conflict:** #3 says save is blocked only by a bad
  scheme/path or a missing key; #12 adds invalid advanced data and a missing
  model after a failed probe for the Settings form. The onboarding form has no
  advanced controls, so the #3 sentence remains the onboarding rule.
- #3 says the credential is bound to the origin and the old secret is never
  sent to a new origin; #12's origin-scoped credential lifecycle is the detailed
  implementation of that rule.
