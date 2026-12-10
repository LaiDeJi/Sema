<!-- prettier-ignore -->
<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/svg/sema-horizontal-white.svg" width="320" />
  <img src="brand/svg/sema-horizontal.svg" width="320" alt="Sema" />
</picture>

# Sema

_Write in another language. Understand every mistake in your own._

[![CI](https://img.shields.io/github/actions/workflow/status/LaiDeJi/Sema/ci.yml?style=flat-square&label=CI)](https://github.com/LaiDeJi/Sema/actions)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.18-3c873a?style=flat-square)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Electron](https://img.shields.io/badge/Electron-47848F?style=flat-square&logo=electron&logoColor=white)](https://www.electronjs.org)
![Platforms](https://img.shields.io/badge/macOS%20%7C%20Windows%20%7C%20Linux-desktop-lightgrey?style=flat-square)

[How it works](#how-it-works) • [Features](#features) • [Languages and levels](#languages-and-levels) • [Providers](#providers) • [Getting started](#getting-started) • [Commands](#commands) • [Project structure](#project-structure) • [Documentation](#documentation)

**English** · [简体中文](README.zh-CN.md)

</div>

Sema is a local-first desktop app for improving your writing in a target language. You write — your
own text or a generated practice topic — and an LLM returns structured feedback: every issue pinned
to an exact quote in your text, with a suggested fix and an explanation in your first language (L1).
Errors are filed automatically to a per-profile mistake journal, which drives statistics and revision
drills built from your own past sentences.

Sema is not Chinese-only and not English-only. Each local profile picks one L1, one target language,
a written variety (where one exists), a level band, and writing scenarios. Feedback follows that
profile: categories are generated per language pair, never from a hard-coded English grammar taxonomy.

> [!IMPORTANT]
> **No backend, BYOK only.** There is no Sema server, account, sync, or telemetry. The Electron main
> process is the backend, and all model calls go directly from your machine to the OpenAI-compatible
> endpoint you configure, with your own API key stored in the OS keychain via Electron `safeStorage`.

## How it works

1. **Write** free text or pick a generated topic, and reach the profile's practice minimum.
2. **Check errors** — issues are marked in place and filed to the mistake journal, with a follow-up
   discussion per issue when you want more detail.
3. **Goal-level improvement** (optional) — a complete model text at your goal level, with teaching
   notes in your L1. You can also hide both texts and **write your own version** before comparing.
4. **Review the journal** — top categories over time, level impressions, and a second opinion on any
   entry you disagree with.
5. **Drill and repeat** — rewrite exercises are built from your real past mistakes, and fresh topics
   are shaped by your profile and your most frequent categories.

Feedback is never applied silently: rewrites are shown as copyable suggestions only, and your draft
is never edited by the model.

## Features

- **Writing studio** — TipTap editor with per-script typography, version history, and two review
  modes: correctness (in-text marks plus a report inspector) and goal-level improvement (a model
  text plus quality-ordered L1 teaching notes, never journal events).
- **Own-version rewrite** — after an improvement, try writing the goal-level version yourself with
  both texts hidden (peek at the exemplar if you want), then compare side by side. An opt-in
  judgement returns a verdict and one L1 note — never a rewrite.
- **Mistake journal** — every settled review appends to an append-only journal. Stats band over the
  last 8 weeks, 6 months, or all time; group by time or category; search and filter; exclude entries
  you know are wrong. Level estimates from past essays are informative only and never override the
  level you chose.
- **Drills** — rounds of 3, 6, or 12 rewrite exercises generated from your journal sentences, with
  judging and a full practice history. Drills reuse your sentences; topics are new prompts.
- **Topics** — batches of up to three practice prompts shaped by your level, variety, scenarios, and
  top mistake categories, each with a required example opening. The latest batch is durable across
  restarts; regenerating replaces it one-way.
- **Profiles** — multiple browser-like local profiles, each with its own L1, target language, UI
  language (`en` / `zh-CN`), level, and scenarios. Runs survive navigation and profile switches;
  they stop only on cancel or app quit.
- **Appearance** — Paper (light) and Night (dark graphite), or follow the system. One app-wide
  choice, defaulting to System.

## Languages and levels

21 languages are supported as L1 or target: Simplified and Traditional Chinese, English, Japanese,
Korean, French, German, Spanish, Portuguese, Italian, Russian, Greek, Ukrainian, Arabic, Hebrew,
Vietnamese, Turkish, Dutch, Polish, Swedish, and Indonesian. Arabic and Hebrew are L1/display
languages in v1; RTL target writing is out of scope for now.

Levels use the framework that fits the target language:

| Framework | Targets         | Bands    |
| --------- | --------------- | -------- |
| HSK       | Chinese         | 1–6, 7–9 |
| JLPT      | Japanese        | N5–N1    |
| TOPIK     | Korean          | 1–6      |
| CEFR      | everything else | A1–C2    |

Written varieties can be chosen where orthography splits — US/UK/Canadian/Australian English,
Brazilian/European Portuguese, and German of Germany/Austria/Switzerland — and feedback follows
your choice. Each level carries a suggested practice minimum (a Sema recommendation, not an official
exam requirement, overridable per document between 20 and 2000 words/characters).

## Providers

Any OpenAI-compatible endpoint works. Sema ships presets for OpenAI, Anthropic, Google Gemini,
DeepSeek, GLM (Zhipu and Z.AI), Qwen (China and International), Kimi (China and International),
Mistral, xAI, Cohere, OpenRouter, opencode Go and Console, SiliconFlow, Groq, Fireworks, DeepInfra,
Together, Cerebras, NVIDIA NIM, Novita, MiniMax, SambaNova, Hugging Face, and Upstage — plus local
runtimes (Ollama, LM Studio, llama.cpp, vLLM) and a fully editable Custom endpoint.

- One app-wide connection: provider, model, and reasoning effort. Model lists are fetched from the
  endpoint's `/v1/models`, with a manual model-ID fallback.
- Quirky endpoints are handled with plain-data escape hatches (required headers, request body,
  provider options) — for example, OpenCode Go's per-run session header is sent automatically.
- Cloud presets own their base URL; only Custom and local endpoints show and edit it.
- API keys live in Electron `safeStorage` (OS keychain) — never in plaintext files or profile data.

> [!NOTE]
> When you run feedback, drills, or topics, the relevant text is sent to **the endpoint you
> configured**. Nothing is sent to Sema (there is no Sema server) or anywhere else.

## Getting started

You need [Node.js](https://nodejs.org) (`>=22.18`; CI uses Node 22) and
[pnpm](https://pnpm.io) 12 (pinned via `packageManager` in `package.json`, so
[Corepack](https://nodejs.org/api/corepack.html) picks it up automatically). Git is the only other
requirement.

```bash
git clone https://github.com/LaiDeJi/Sema.git
cd Sema
pnpm install
pnpm dev
```

First run:

1. Create a profile: your L1, target language and variety, level, UI language, and scenarios.
2. Connect a provider: pick a preset (or Custom), paste your API key, and choose a model.
3. Write something at or past the practice minimum, then choose **Check errors**.

> [!TIP]
> No API key handy? Run [Ollama](https://ollama.com) locally, pull a model, and pick the **Ollama**
> preset — Sema talks to `http://localhost:11434/v1` like any other endpoint.

> [!NOTE]
> Sema is at `0.0.1` and under active development; there are no published downloads yet, so run it
> from source. Builds are unsigned (code signing is out of scope for v1).

To build and package a local app instead of running in dev:

```bash
pnpm build                                # main, preload, renderer → packages/app/out
pnpm --filter @sema/app package           # electron-builder --dir → packages/app/release
```

Packaging targets the platform you run it on: DMG for macOS, NSIS for Windows, AppImage for Linux.

## Commands

| Command                             | What it does                                              |
| ----------------------------------- | --------------------------------------------------------- |
| `pnpm dev`                          | Electron app via electron-vite (renderer HMR)             |
| `pnpm build`                        | Build main, preload, and renderer                         |
| `pnpm test`                         | Vitest: shared contract tests and app/main/renderer tests |
| `pnpm typecheck`                    | `tsc` over every package and `scripts/`                   |
| `pnpm lint`                         | ESLint (type-checked)                                     |
| `pnpm format` / `pnpm format:check` | Prettier write / verify                                   |

CI runs typecheck, tests, lint, format check, and build on every push and pull request. Enable the
format-on-commit hook once per clone with `git config core.hooksPath .githooks`.

There is also a smoke harness (`scripts/smoke-*.ts`) that drives the real Electron app over the
Chrome DevTools Protocol against local mock LLM servers. It is separate from `pnpm test` — see
[docs/agents/smoke-harness.md](docs/agents/smoke-harness.md) for the boot recipe and script table.

## Project structure

```text
packages/
  shared/                 Types, Zod schemas, prompt templates, IPC contract.
                          No Node/Electron APIs — stays portable.
  app/
    src/main/             All privileged work: profiles, documents, journal,
                          drills, topics, feedback runs, connection, storage.
    src/preload/          Typed IPC bridge exposed to the renderer.
    src/renderer/         React UI (unprivileged): studio, journal, drills,
                          topics, settings, onboarding.
scripts/                  Smoke scripts and mock LLM servers (dev only).
docs/
  design/                 Settled UI/UX spec, one file per surface.
  adr/                    Architecture decision records.
  agents/                 Issue tracker, triage labels, smoke harness notes.
brand/                    Logo masters (outlined SVGs), icons, guidelines.
wayfinder/                Research maps behind the design spec.
```

## Architecture

- **Main is the backend; the renderer is unprivileged.** No file I/O, API keys, or direct LLM calls
  in the renderer — everything goes through typed IPC whose contract lives in `packages/shared`.
  Lint enforces this boundary.
- **Structured feedback only.** All LLM output goes through `streamObject`/`generateObject` from the
  AI SDK v7 with Zod schemas from `packages/shared`: an exact quote and 1-based occurrence, a
  free-form category, a suggested fix, and an explanation in L1. Main resolves quotes to document
  spans; the model never computes offsets.
- **Prompts are versioned and composed.** One base prompt (purpose, language/fidelity rules) plus a
  feature task plus a request context. Your text is fenced source data, never instructions.
- **Portable storage first.** Documents are one JSON file each under Electron `userData`, the journal
  is append-only `events.jsonl` records, and SQLite is only a rebuildable index. All writes are
  atomic (temp file + rename), so `userData` survives reinstalls.
- **Stack.** Electron + React 19 + TipTap (open-source extensions) + Tailwind CSS (shadcn/ui only
  for controls, overlays, and forms), TypeScript everywhere, pnpm monorepo, `better-sqlite3`,
  i18next with `en` + `zh-CN`.

The full non-negotiable rules and data layout are in [AGENTS.md](AGENTS.md); judgement calls and
gotchas live in [CODING_STANDARDS.md](CODING_STANDARDS.md).

## Documentation

- [docs/design/](docs/design/README.md) — the settled UI/UX specification, one file per surface
  (studio, journal, drills, topics, settings, typography, prompts).
- [docs/adr/](docs/adr/) — architecture decisions: written varieties, durable topic batches,
  revision inference, wire-schema handling, improvement guidance, appearance (Night mode).
- [GLOSSARY.md](GLOSSARY.md) — the project's vocabulary (written variety, practice minimum, run,
  settle, version, …).
- [CODING_STANDARDS.md](CODING_STANDARDS.md) — existing-local-state, scrolling, wire-schema, and
  async-run rules.
- [brand/guidelines.md](brand/guidelines.md) — the Quote S identity: clear space, minimum sizes,
  colour, and misuse rules. The wordmark is outlined paths and must never be retyped.
