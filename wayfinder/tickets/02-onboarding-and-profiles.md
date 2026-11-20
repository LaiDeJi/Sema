---
id: '02'
title: Onboarding & profiles
type: prototype
status: closed
claimed_by: 'ui session'
blocked_by: []
created: 2026-11-19
---

## Question

What is the first-run experience? The user creates a profile — first language
(L1), target language, UI language, level band, and writing scenarios — then
connects an OpenAI-compatible provider with their own API key: preset display
name with editable base URL, model list fetched from `/v1/models` with a
manual model-ID fallback, key stored in `safeStorage`. Design the provider
form once; [Settings](11-settings.md) reuses it. What are the validation and
error states, and where does the flow hand off into the app shell?

Resolve with a throwaway HTML prototype in the Paper language, linked from this
ticket, never merged.

## Resolution

Prototype: [sema-onboarding-prototype.html](../../prototype/sema-onboarding-prototype.html)
— the settled flow in Paper; the floating bar deep-links demo states (`?scene=
fresh|invalid|fetching|auth|unreachable|empty|loaded|v1fix|saved|profile|add|
handoff`). Two verdicts: 2026-11-19 chose the one-column structure (A) over two
screens and a fully expanded form; 2026-11-20 **separated the model connection
from profile creation**, because profiles are frequent and cheap while the
connection is rare and app-level.

**The first-run state: two screens.** No rail, no document bar: one 480px column
centred on `--surface-desk`, wordmark 18px italic, title 25px/500, sub
12.5px `--text-3`. Screen 1 is 先连接模型 — the gate, since nothing in Sema works
without a model. Screen 2 is 先建一个档案; a two-step indicator reads
1 模型 → 2 档案. Screen 1's copy precedes the profile, so it carries its own
compact 界面语言 picker in the top-right — the same popover list over every
language; the profile's 界面语言 takes over from handoff. Screen 1 ends with
保存连接 → summary row + 下一步. 下一步 opens screen 2, whose 返回 goes back to
the summary (the connection stays saved). Screen 2 ends with 开始写作 and
"之后可以随时在设置里修改。".
Every picker in the flow is one component — a field button that opens a popover
list of rows (label, optional secondary line, ✓) — used for 母语, 练习语言,
界面语言, 水平 and the provider form's 预设 and 模型; only the two language lists
carry a search box. Saving or cancelling the connection scrolls the summary back
into view; 下一步 and 返回 open their screen at the top. The add-profile
entry point (＋新建档案… in the profile popover) skips screen 1 entirely: it
reuses screen 2's column with the title 再建一个档案 and a "← 返回写作" link, then
returns to the shell with the new profile active.

**The connection is app-level.** One active connection serves every profile, so
creating a profile never asks for it again. It lives outside the profile files:
`userData/connections.json` holds one entry — display name, base URL, resolved
base URL, model ID, credential id, verification stamp, never a secret — and the
key sits in `safeStorage` under `connection:<credentialId>`. Add-profile shows no
provider UI and 开始写作 never checks the connection there; 模型与连接… opens
Settings, where a change applies to every profile at once.

**Profile fields and defaults.** 档案名字 is required (trim, 1–24 chars).
母语 and 练习语言 are searchable pickers over endonyms with the English name as
a secondary line. 简体中文 and 繁體中文 are separate entries (both use HSK).
Each picker disables the row already chosen in the other field — carrying a
母语 or 练习语言 pill — so 母语 and 练习语言 can never match; the submit check
stays as a backstop. Editable defaults: 母语 from the OS locale when supported
(else 简体中文), 练习语言 English unless 母语 is English (then 简体中文),
界面语言 zh-CN when 母语 is Chinese else en. 界面语言 is the same popover list
over every profile language, and every row is selectable; screen 1 mounts it as
a compact control in its header. Copy resolves to 简体中文 for zh-hans and to
English for every other locale until its own copy ships; while the selection
runs on the fallback, a hint says "这个界面的翻译还没有完成，先显示英文。" —
under the header on screen 1, under the field on screen 2. Adding a translation
later is a copy-only change. It re-renders the whole onboarding immediately; it
is profile data and is applied at handoff.

水平 is scoped to the target language's scale: HSK 3.0 (1–6 plus the combined
7–9 band) for both Chinese variants, JLPT N5–N1 for Japanese, TOPIK 1–6 for
Korean, and CEFR A1–C2 as the fallback for every other target (English included).
The field label names the scale (水平 · HSK). Switching 练习语言 resets the level to
that scale's middle band (HSK 5, N3, TOPIK 3, B1). The level is the user's
self-selected band and is never overridden by estimates. The profile stores
framework + level (e.g. `{ hsk, '4' }`); descriptors live in the catalog, not in
settings.json. 练习题材 is optional: six preset chips (日常记叙, 工作邮件, 观点议论,
旅行随笔, 故事创作, 图表描述) plus custom free-text chips (Enter adds, × removes);
nothing is selected by default.

**Validation.** Profile errors appear only after 开始写作, inline under the field
in 11px `--feedback`; the first invalid field is focused and scrolled into view.
The CTA is never disabled. Copy: "写一个名字，1–24 个字。" · "母语和练习语言不能相同。"
`aria-invalid` on the failing field, an `aria-live` announcement on submit. The
profile is not written until 开始写作 succeeds; screen 1 cannot be passed until
保存连接 succeeds.

**Provider form — designed once, reused by Settings (ticket 11).** Research:
[ai-endpoint-presets.md](../../docs/research/ai-endpoint-presets.md). One entry
is a name, a normalized Base URL, one model ID, a stable credential reference and
a verification stamp — never a model catalog, never an inline key. Presets are
constants carrying only a name, base URL and docs link — no models, no catalog.
The v1 set is curated from Hermes' model-provider profiles and models.dev
(opencode): DeepSeek, GLM (Zhipu), Qwen (DashScope), Kimi (Moonshot), OpenAI,
OpenRouter, SiliconFlow, Groq, Fireworks, DeepInfra, Together, Mistral, xAI,
Cerebras, NVIDIA NIM, Novita, Upstage, Ollama, LM Studio, plus 自定义. Only OpenAI-compatible, API-key endpoints are listed:
OAuth-only providers, non-chat wire protocols (Anthropic messages, Responses,
Bedrock), coding-plan gateways and the long tail of resellers stay out. Presets
fill 显示名称 and Base URL, both editable.

The probe is the only connection test: 获取模型列表 trims and strips trailing
slashes, rejects a path ending in /models or /chat/completions ("Base URL 应该是
服务根地址…"), then GETs `{base}/models` with the key (8 s). On a 404 it retries
the `/v1` alternate once; when the alternate answers, the form shows "实际端点：
…/v1" and the saved record keeps `resolvedBaseUrl`. Success shows "✓ N 个模型 ·
已验证" and a model picker with the first model preselected; 401/403 → "密钥被
拒绝（401）。…"; network → "连不上这个端点。…"; empty list → "端点没有返回模型。
手动填写模型 ID。" The button becomes 重试. The model list is a suggestion only:
`modelId` is free text and the manual field stays available.

A key is required unless the host is local (localhost/127.0.0.1/0.0.0.0 —
Ollama). API 密钥 is a password field, write-only: the hint says "只写入系统钥匙
串。"; after saving, the field is empty with "已保存 · 留空沿用". The credential is
bound to the origin (scheme + host + port): editing across origins clears the
stored-key state, the placeholder becomes "端点已更改 · 请重新填写" and the hint
"旧端点的密钥不会发送到新地址。"; the old secret is never sent to the new origin.
Editing within the same origin keeps the key.

保存连接 is never blocked by reachability — only a bad scheme/path or a missing
key stop it. A missing 模型 makes save run the probe itself: success fills the
first model and saves 已验证 in the same click, so a default provider needs only
a key; a 401, an unreachable endpoint or an empty list opens the manual model
field (focused) where an ID can be typed and saved 未验证. With a model already
chosen, save is instant and a 401 or a network failure still saves, marked
未验证. The manual field also appears whenever a model error renders — no error
state is a dead end. The form then collapses to the summary row: dot · 显示名称 ·
model ID · 已验证 / 未验证 · 密钥已保存 / 无需密钥 · 更换, plus the saved note
and, when applicable, 实际端点, followed by 下一步. 未验证 reads "连接已保存，
但还没验证通过；批改可能失败。可以稍后在设置里重试。". 更换 reopens the form
prefilled; 取消 restores the last saved snapshot; editing any field marks the
connection unsaved and drops back to the form, so 下一步 is unavailable until
保存连接 succeeds again. Keys live only in `safeStorage`, keyed by a stable
credential id — the record has no `apiKey` field, so a key cannot be represented
in the profile. Onboarding shows no advanced escape hatches (ticket 11).

**Handoff.** 开始写作 validates the profile, appends it, and opens the settled
rail shell (ticket 01) on 写作 with the empty first-document state (开始第一篇 ·
新建文档 · 去选题) and the one-time toast "档案已保存 · 全部保存在本机". The
connection is already saved and may be 未验证 — screen 1 said feedback may fail,
and ticket 03 owns the call state. There is no "skip" on screen 1: feedback needs
a model. The prototype auto-opens the profile popover on arrival for review only;
production does not.

**Profile popover (closes ticket 01's deferred item).** The rail's foot card
opens an anchored popover: the profile list (avatar disc, name, L1 → L2 · level,
✓ on the active one), a divider, ＋ 新建档案… (the profile screen only — the
app-level connection is already set) and 模型与连接… (Settings; the connection is
app-level and a change applies to every profile). Switching happens here only and
swaps the active profile together with its UI language. Profile deletion is not
part of the v1 popover; if it is added later it belongs to Settings.

**Post-map shared work.** The level catalog belongs in
`packages/shared/src/levels.ts` — framework id, the target languages it maps to,
and level codes with zh + en labels and descriptors — so prompts can pass the
framework name and the renderer can read labels without duplicating data.
`ProfileSettingsSchema.level` and `FeedbackSchema.estimatedLevel` are today both
`z.enum(CEFR_LEVELS)`; both must become framework-scoped (e.g. `{ framework,
level }` and an estimate that names its framework). That is implementation work
after the map, per the rule that no app code changes during it.

The connection record grows: `credentialId` (generated once, never derived from
the URL), `resolvedBaseUrl?`, `verifiedAt?`, optional `modelLabel?`, and —
Settings only — `headers?`, `requestBody?`, `providerOptions?` as plain data plus
`quirks?` (an enum naming code in `src/main`, replacing `transformRequestBody`;
AGENTS.md's provider line needs that edit post-map). It is stored once at
`userData/connections.json`, not inside a profile, and the `safeStorage` entry is
`connection:<credentialId>`. AGENTS.md's data layout moves "provider config" out
of `profiles/<id>/settings.json` in the same post-map edit. Presets become
constants in `packages/shared`: `{ id, name, baseUrl, docsUrl }`, no models.
App-level settings get `schemaVersion`; the loader drops unknown keys with
recorded warnings instead of failing. No service catalog, no refresh host, no
fallback chains, no `key_cmd`, no multi-wire adapters.

**Not decided here.** Settings' provider editing and escape hatches (ticket 11);
topic generation (10); the studio's empty-state internals beyond the handoff
placeholder (06). All onboarding copy ships in zh + en; screen 1 carries its own
list, and the profile's interface language applies from handoff.
