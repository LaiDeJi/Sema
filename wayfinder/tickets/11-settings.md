---
id: '11'
title: Settings
type: grilling
status: open
claimed_by: ''
blocked_by: ['01']
created: 2026-11-19
---

## Question

What does settings own, and how does each part present? Provider editing (whether
the app-level connection stays singular — onboarding's model is one active
connection shared by every profile — or becomes a list), writing scenarios, UI
language, level. Reuses the provider form decided in
[Onboarding & profiles](02-onboarding-and-profiles.md); the mechanism research
is [ai-endpoint-presets.md](../../docs/research/ai-endpoint-presets.md). Decide
how editing the connection works (origin change and key re-entry, unverified
state and retry, the effect on every profile at once) and how the escape hatches
map into the connection record: `headers` / `requestBody` / `providerOptions` as
data and a `quirks` selector instead of a stored function.

Grilling ticket: deliver spec-ready prose.
