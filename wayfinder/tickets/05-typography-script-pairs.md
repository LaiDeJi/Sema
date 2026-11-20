---
id: '05'
title: Typography for script pairs
type: research
status: closed
claimed_by: 'research subagent'
blocked_by: []
created: 2026-11-19
---

## Question

Collect the facts the typography policy needs: Chromium font fallback per
script on macOS and Windows; system fonts for Simplified/Traditional Chinese,
Japanese, Korean, Cyrillic, Greek, Arabic, Hebrew; Inter's Cyrillic and Greek
coverage for prose; per-script size and line-height conventions against the
current tokens (19px / 1.85); the font stacks multilingual writing apps ship
(Joplin, Zettlr, Mark Text, Logseq — fonts only; their visual design is
already in docs/research/open-source-writing-apps-design.md); RTL effort in
ProseMirror/TipTap; smart quotes and mixed CJK-Latin punctuation at the CSS
level.

AFK: background subagent. Write the report to
`../research/typography-script-pairs.md` and link it from this ticket.

## Resolution

[Full report](../research/typography-script-pairs.md).

Facts that bind every downstream choice: Chromium matches `font-family` per
character, then falls back by platform table — on Windows, Cyrillic and Greek
fall back to Times New Roman and Hebrew to David/Segoe UI, so every target
script must be named explicitly in the stack. The current build imports only
Inter's Latin subsets (`main.tsx`), so Cyrillic/Greek prose is not Inter at
all; importing the full weight files fixes it. The current
`'PingFang SC', 'Microsoft YaHei'` stack is a Traditional-Chinese bug —
`PingFang TC` / `Microsoft JhengHei` are the right names, and SC and TC must
never share a stack. Recommended prose metrics against the current 19px /
1.85: Latin, Cyrillic, Greek 19/1.8; CJK 18/1.85; Arabic 19/1.95; Hebrew
19/1.85 — always unitless. CJK needs `text-autospace: normal` (Chromium's
shipping initial value is `no-autospace`), `line-break: strict`,
`text-align: start`; smart quotes are per-language (Simplified `“”`,
Traditional `「」`, French/Russian `«»`), never one global toggle;
`hanging-punctuation` is not available in Chromium. RTL as a target language
is estimated at 8–12 dev-days (per-block direction, bidi-caret QA, native
review) versus 1–2 days for RTL only as an L1 display language; the report
recommends target-out / L1-display-in for v1, while keeping logical CSS
properties and profile-derived `lang`/`dir` from day one.
[Mixed-script typography policy](07-mixed-script-typography-policy.md) turns
these facts into policy.
