---
id: '01'
title: App shell & navigation
type: prototype
status: closed
claimed_by: 'ui session'
blocked_by: []
created: 2026-11-19
---

## Question

How does a user move between the surfaces — studio (write + feedback), journal
& stats, drills, topics, onboarding & profiles, settings — and what is the
app's chrome: sidebar, top tabs, or something else? Where do profile, level,
and provider state show?

Resolve with a throwaway HTML prototype of the shell in the Paper language, in
the style of `prototype/sema-ui-prototype.html`: linked from this ticket, never
merged into the app. One window. The current renderer (top bar, editor pane,
inspector pane) is the seed for the studio surface.

## Resolution

Prototype: [sema-ui-shell-prototype.html](../../prototype/sema-ui-shell-prototype.html)
— three chrome candidates in Paper, switchable with `?chrome=rail|tabs|bar` and
`?surface=…`. Verdict 2026-11-19: **A, the persistent left rail**; top tabs (B)
and the slim bar with a `⌘K` palette (C) rejected.

**Shell.** One window; the app chrome is a persistent left rail plus a
per-surface content area. Rail width 208px at window widths ≥900px, collapsing
to 64px (labels hidden, profile becomes an avatar) below 900px. Rail ground is
`--surface-bar` with a 1px `--line` right border. Top: the wordmark (Inter
italic, 17px). Five items at 13px with an 8px rhythm: 写作 · 错题本 (with a
tabular count) · 专项练习 · 选题 · 设置. The active item is ink at weight 500
with a 2px ink left indicator and the soft hover ground; inactive items are
`--text-2`. Colour is never used for navigation state. The rail is the only
persistent chrome: journal & stats, drills, topics and settings each open with
their own page header (22px title, 12px sub, one primary action) instead of a
shared document bar. Screen readers get `aria-current="page"`; a skip link
precedes the rail.

**Profile, level, provider.** All three live in the rail's pinned foot card,
not in the studio bar: avatar disc (26px, ink ground, initials in
`--accent-ink`), profile name (13px), `L1 → L2 · level` (10.5px `--text-3`),
then a provider line — a 6px ink dot plus `DeepSeek · 已保存`. Clicking the card
opens an anchored popover listing the profiles (current one checked) and
offering 新建档案… and 模型与连接…. The studio's document bar carries only
document identity (练习 / title / kind tag) and studio actions (获取反馈 /
重新批改, 回到写作); level is not repeated there.

**Surfaces & navigation.** One click from the rail to any surface. No top tabs,
no command palette. The studio keeps its own 54px document bar so document
identity and feedback actions stay in the studio's layer. Onboarding is a
pre-shell state: no rail, no document bar — a single 480px column (profile
name, L1, target language, level, provider with key status), entered from
新建档案… in the profile popover, left via 开始写作. Profile switching happens
only in that popover.

**Rejected for v1.** Top tabs: five labels plus document identity and actions
crowd one 54px line, and tabs read as documents. Slim bar + `⌘K` palette:
surface discovery depends on a learned shortcut, too much hiding for a writing
app with few, frequently crossed surfaces.

**Not decided here.** Journal/drill/topics/settings internals (tickets 08–11);
onboarding fields and validation (ticket 02); the profile popover's full
contents wait for ticket 02, though its placement is settled as "in the shell,
never inside the studio bar".
