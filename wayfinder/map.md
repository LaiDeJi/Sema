---
label: wayfinder:map
title: Sema UI/UX design
status: open
created: 2026-11-19
---

# Sema UI/UX design

## Destination

docs/design/*.md — one UI/UX spec file per v1 surface (studio, app shell,
journal & stats, drill, topics, onboarding & profiles, settings, plus the
cross-cutting LLM-states and typography policies), written spec-ready as each
decision ticket resolves, validated by throwaway Paper-styled HTML prototypes.
Implementation happens after the map, never inside it.

## Notes

- Paper is the fixed seed: tokens in packages/app/src/renderer/src/styles.css,
  prototype/sema-ui-prototype.html. Dark mode and themes B/C are out of scope.
- Prototype tickets build self-contained throwaway HTML in the prototype's
  style, linked from the ticket, never merged.
- AGENTS.md product rules bind every ticket: never auto-apply rewrites;
  explanations in the user's L1; shadcn for controls/overlays/forms only,
  core writing/feedback surfaces hand-built; UI ships en + zh-CN.
- Skills per type: prototype → "prototype" + "frontend-design"; grilling →
  "grilling" + "domain-modeling". Read
  docs/research/open-source-writing-apps-design.md before any research that
  overlaps it.
- Research tickets run as background subagents; findings land under
  wayfinder/research/ and are linked from the ticket.
- Resolutions are written spec-ready; "Assemble the spec" consolidates them.
- Tracker mechanics: wayfinder/README.md. Frontier query: node wayfinder/frontier.mjs.

## Decisions so far

<!-- one line per closed ticket, ending with a link to the ticket that holds the detail -->

- [Feedback-on-writing UI patterns](tickets/04-feedback-ui-patterns.md): span
  mark plus an ordered review queue; the diff and the L1 explanation live in
  the card, category is a text label not a hue, the only action is Copy. Plus
  a journal-backed "seen N×" chip and a delayed whole-text level impression.
- [Typography for script pairs](tickets/05-typography-script-pairs.md): name
  every target script explicitly (platform fallback is wrong for prose —
  Times New Roman for Cyrillic/Greek on Windows); import Inter's full subsets;
  SC and TC never share a stack; per-script metrics 19/1.8, CJK 18/1.85,
  Arabic 19/1.95; RTL as target costs 8–12 dev-days vs 1–2 as L1 display.
- [App shell & navigation](tickets/01-app-shell-and-navigation.md): persistent
  208px left rail (64px collapsed) with profile, level and provider in a pinned
  foot card; the studio keeps its own document bar; no top tabs, no ⌘K palette;
  onboarding is a pre-shell state.
- [Onboarding & profiles](tickets/02-onboarding-and-profiles.md): first run is
  two pre-shell screens inside the one 480px column — 连接模型 (the gate, with its
  own 界面语言 list) then 建档; the connection is app-level
  (`connections.json`, `connection:<credentialId>`, one active connection shared
  by every profile) and add-profile never shows provider UI; every picker is the
  same popover list; levels follow the target's framework (HSK 3.0 / JLPT /
  TOPIK / CEFR); 简体中文 and 繁體中文 are separate entries with the other side
  disabled; the interface-language list offers every language, untranslated ones
  running on English copy; optional scenario chips; the provider form — presets
  without models, a `/models` probe with `/v1` retry, a resolved URL and
  已验证 / 未验证 state, a model-less save runs the probe and takes the first
  model, save never blocked by reachability, origin-scoped write-only key in
  `safeStorage`; the handoff goes to the rail shell on 开始写作; the profile
  popover holds switching, ＋新建档案… and 模型与连接….
- [LLM call states](tickets/03-llm-call-states.md): snapshot-based runs settle
  once; status-only streaming with a locked editor; seven failures tell the
  reason only, raw provider text goes to a size-rotated global log; every review
  saves a version, unchanged text files nothing; each essay's own word target
  gates feedback; success verifies the connection, 401/404 un-verifies it.
- [Feedback presentation in the studio](tickets/06-feedback-presentation-in-the-studio.md):
  review is a read-only settled version; one-red two-tier marks (active solid,
  the rest dotted hairlines, no numbers on marks, 全部标记 hides the hairlines);
  quote → fix cards with Copy as the only action and the L1 explanation behind
  the selection; document-order ‹ 3 / 12 › + j / k; journal-backed 见过 N 次
  (same category + normalized quote); switch-and-read versions; the new-essay
  word-target picker with its blocked guard.

## Not yet specified

- Drill exercise taxonomy: LLM-judged vs. self-graded, and whether drills need
  a shared-contract schema change. Sharpens inside "Drill mode".
- Journal → drill material pipeline: how past errors become exercise material
  (needs "Journal & stats" + "Drill mode").
- Topic freshness: dedupe against used topics, reroll history (needs "Topics").
- The accessibility bar v1 commits to (after the first surfaces exist).

## Out of scope

- Dark mode, and research-doc themes B (chalkboard) and C (manila): Paper is
  settled.
- Any app code change during the map; implementation is post-map.
- AGENTS.md v1 exclusions: sync, collaboration, SRS scheduling, offline/local
  models, telemetry, code signing, QR pairing.
- Formal placement exams and exam item banks: v1 estimates levels from
  self-selection plus feedback, and a level is never changed automatically.
- Provider catalogs, remote model metadata, fallback chains and multi-wire
  adapters: one OpenAI-compatible entry with one key (tickets 02 and 11).
