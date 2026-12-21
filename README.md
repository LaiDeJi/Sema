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

[How it works](#how-it-works) • [Features](#features) • [Screenshots](#screenshots) • [Languages and levels](#languages-and-levels) • [Providers](#providers) • [Getting started](#getting-started) • [Commands](#commands) • [Project structure](#project-structure) • [Architecture](#architecture) • [Your data](#your-data) • [Documentation](#documentation)

**English** · [简体中文](README.zh-CN.md)

</div>

Sema is a local-first desktop app for improving your writing in a target language. You write — your
own text or a generated practice topic — and an LLM returns structured feedback: every issue pinned
to an exact quote in your text, with a suggested fix and an explanation in your first language (L1).
Errors are filed automatically to a per-profile mistake journal, which drives statistics and revision
drills built from your own past sentences. Your documents, journal, drills, topics, and connection
live on this device as portable files.

Sema is not Chinese-only and not English-only. Each local profile picks one L1, one target language,
a written variety (where one exists), a goal level, and writing scenarios. Feedback follows that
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
4. **Review the journal** — top categories over time, your goal level beside recent first-analysis
   estimates (with a one-band raise suggestion only on strong evidence), and a second opinion on
   any entry you disagree with.
5. **Drill and repeat** — rewrite exercises are built from your real past mistakes, and fresh topics
   are shaped by your profile and your most frequent categories.

Feedback is never applied silently: rewrites are shown as copyable suggestions only, and your draft
is never edited by the model.

## Features

- **Writing studio** — TipTap editor with per-script typography and version history. Correctness
  reviews mark issues in place beside a report inspector; each issue has a copy-only suggested fix,
  an L1 explanation, and a follow-up discussion thread saved on that version. Goal-level improvement
  shows a complete exemplar with essay-ordered L1 teaching notes and never writes issues or journal
  events.
- **History** — every saved document on the profile, newest first, with its kind, word count, and
  last-updated date; opening a row returns to Writing. Untouched blank drafts stay out of the list
  until they are written or reviewed.
- **Own-version rewrite** — after an improvement, write your own goal-level version with both texts
  hidden (peek at the exemplar if you want), then compare side by side. An opt-in judgement returns
  one verdict and one L1 note, never a rewrite. The attempt and any verdict are session-only: they
  never become a version, edit your draft, or write a journal event.
- **Mistake journal** — every settled correctness review appends to an append-only journal. Stats
  band over the last 8 weeks, 6 months, or all time; group by time or category; search and filter;
  exclude entries you know are wrong, with an optional second opinion. The level band shows your goal
  level (`Goal level: B1`) beside the first analyses of your last six essays (within 90 days). It
  suggests raising the goal level by one band only when at least 5 of those 6 sit above it, spanning
  at least 14 days; applying is explicit and undoable, and **Not now** dismisses it until 5 more
  essays' first analyses. Estimates at or below your goal level stay visible as evidence but trigger
  no suggestion, and estimates never change your goal level on their own.
- **Drills** — rounds of 3, 6, or 12 rewrite exercises generated from your journal sentences, with
  judging and a full practice history. Drills reuse your sentences; topics are new prompts.
- **Topics** — batches of up to three practice prompts shaped by your goal level, written variety,
  scenarios, and top mistake categories, each with a required example opening. The latest batch is
  durable across restarts; regenerating replaces it one-way.
- **Profiles** — multiple browser-like local profiles, each with its own L1, target language and
  written variety, UI language (`en` / `zh-CN`), goal level, and scenarios. Runs survive navigation and
  profile switches; they stop only on cancel or app quit.
- **Appearance** — Paper (light) and Night (dark graphite), or follow the system. One app-wide
  choice, defaulting to System.

## Screenshots

Real captures from the Electron app on an isolated local profile with a local mock OpenAI-compatible
endpoint; the Simplified Chinese UI set is in
[README.zh-CN.md](README.zh-CN.md#截图).

| Paper (light)                                                                                                                                                             | Night                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Correctness review**<br>![Correctness review in Paper: in-text issue marks beside the report inspector](docs/screenshots/en/correctness-paper.png)                      | **Correctness review**<br>![Correctness review in Night: the same in-text marks and report inspector in the dark theme](docs/screenshots/en/correctness-night.png) |
| **Goal-level improvement**<br>![Goal-level improvement in Paper: two-column original and exemplar diff with L1 teaching notes](docs/screenshots/en/improvement-paper.png) | **Goal-level improvement**<br>![Goal-level improvement in Night: two-column diff and teaching notes in the dark theme](docs/screenshots/en/improvement-night.png)  |
| **Own-version compare**<br>![Own-version compare in Paper: a session-only attempt beside the exemplar with diff marks](docs/screenshots/en/own-version-paper.png)         | **Own-version compare**<br>![Own-version compare in Night: the attempt and exemplar side by side in the dark theme](docs/screenshots/en/own-version-night.png)     |

## Languages and levels

21 languages are available as L1 and 19 as target: Simplified and Traditional Chinese, English,
Japanese, Korean, French, German, Spanish, Portuguese, Italian, Russian, Greek, Ukrainian, Arabic,
Hebrew, Vietnamese, Turkish, Dutch, Polish, Swedish, and Indonesian. Arabic and Hebrew are
L1/display-only in v1 (no RTL target writing): they are offered in the L1 picker and prose display,
not as target languages.

Levels use the framework that fits the target language:

| Framework | Targets         | Bands    |
| --------- | --------------- | -------- |
| HSK       | Chinese         | 1–6, 7–9 |
| JLPT      | Japanese        | N5–N1    |
| TOPIK     | Korean          | 1–6      |
| CEFR      | everything else | A1–C2    |

A profile's one chosen level is its goal level — the level you want to write at. Feedback, model
texts, topics, and drills follow it; estimates from past essays never change it automatically.

Written varieties can be chosen where orthography splits — US/UK/Canadian/Australian English,
Brazilian/European Portuguese, and German of Germany/Austria/Switzerland — and feedback and generated
topics follow your choice. Each goal level carries a suggested practice minimum (a Sema recommendation,
not an official exam requirement, overridable per document between 20 and 2000 words/characters).

## Providers

Any OpenAI-compatible endpoint works. Sema ships presets for OpenAI, Anthropic, Google Gemini,
DeepSeek, GLM (Zhipu and Z.AI), Qwen (China and International), Kimi (China and International),
Mistral, xAI, Cohere, OpenRouter, opencode Go and Console, SiliconFlow, Groq, Fireworks, DeepInfra,
Together, Cerebras, NVIDIA NIM, Novita, MiniMax, SambaNova, Hugging Face, and Upstage — plus local
runtimes (Ollama, LM Studio, llama.cpp, vLLM) and a fully editable Custom endpoint.

- One app-wide connection: provider, model, and reasoning effort. Model lists are fetched from the
  endpoint's `/v1/models`, with a manual model-ID fallback.
- Reasoning effort resolves endpoint-reported values from the `/models` probe first, then a bundled
  models.dev snapshot generated at release time by `scripts/sync-model-efforts.ts`, then a generic
  low/medium/high fallback. The snapshot is never fetched at runtime, endpoint-reported values
  persist in the connection catalog, and conflicting snapshot entries fall back rather than guess
  (ADR-0009).
- Quirky endpoints are handled with plain-data escape hatches (required headers, request body,
  provider options) plus a `quirks` selector for `response_format` behavior — for example, OpenCode
  Go's per-run session header is sent automatically.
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

1. Create a profile: your L1, target language and variety, goal level, UI language, and scenarios.
2. Connect a provider: pick a preset (or Custom), paste your API key, and choose a model.
3. Write something at or past the practice minimum, then choose **Check errors**.

> [!TIP]
> No API key handy? Run [Ollama](https://ollama.com) locally, pull a model, and pick the **Ollama**
> preset — Sema talks to `http://localhost:11434/v1` like any other endpoint.

> [!NOTE]
> Sema is at `0.0.1` and under active development; there are no published downloads yet, so run it
> from source. Builds are unsigned (code signing is out of scope for v1).

To build and package a local app, use the packaging commands in [Commands](#commands).

## Commands

| Command                             | What it does                                                                        |
| ----------------------------------- | ----------------------------------------------------------------------------------- |
| `pnpm dev`                          | Electron app via electron-vite (renderer HMR)                                       |
| `pnpm build`                        | Build main, preload, and renderer → `packages/app/out`                              |
| `pnpm --filter @sema/app package`   | Build and package a local app via electron-builder `--dir` → `packages/app/release` |
| `pnpm test`                         | Vitest: shared contract tests and app/main/renderer tests                           |
| `pnpm typecheck`                    | `tsc` over every package and `scripts/`                                             |
| `pnpm lint`                         | ESLint (type-checked)                                                               |
| `pnpm lint:fix`                     | ESLint with `--fix`                                                                 |
| `pnpm format` / `pnpm format:check` | Prettier write / verify                                                             |

Packaging targets the platform you run it on: DMG for macOS, NSIS for Windows, AppImage for Linux.

CI runs typecheck, tests, lint, format check, and build on every push and pull request. Enable the
format-on-commit hook once per clone with `git config core.hooksPath .githooks`.

There is also a smoke harness (`scripts/smoke-*.ts`) that drives the real Electron app over the
Chrome DevTools Protocol against local mock LLM servers. It is separate from `pnpm test` — see
[docs/agents/smoke-harness.md](docs/agents/smoke-harness.md) for the boot recipe and script table.

## Project structure

```text
packages/
  shared/                 Types, Zod schemas, prompt builders, model-effort snapshot,
                          and IPC contract. No Node/Electron APIs — stays portable.
  app/
    src/main/             All privileged work: profiles, documents, journal,
                          drills, topics, feedback, discussion, shadow judgement,
                          runs, connection, logging, storage.
    src/preload/          Typed IPC bridge exposed to the renderer.
    src/renderer/         React UI (unprivileged): writing studio, history,
                          journal, drills, topics, settings, onboarding.
scripts/                  Smoke scripts, mock LLM servers, and the release-time
                          model-effort snapshot generator (dev only).
docs/
  design/                 Settled UI/UX spec, one file per surface.
  adr/                    Architecture decision records.
  research/               Background research notes (endpoint presets, writing apps, word counts).
  screenshots/            Captured app views used by the READMEs (English and zh-CN).
  agents/                 Issue tracker, triage labels, domain docs, smoke harness notes.
brand/                    Logo masters (outlined SVGs), icons, guidelines.
wayfinder/                Research maps behind the design spec.
```

## Architecture

- **Main is the backend; the renderer is unprivileged.** No file I/O, API keys, or direct LLM calls
  in the renderer — everything goes through typed IPC whose contract lives in `packages/shared`.
  ESLint enforces this boundary.
- **No browser shell commands.** Main installs a minimal application menu (macOS app/Window roles plus
  Edit text-editing and clipboard roles; no View menu; menu bar hidden off macOS) and swallows reload,
  devtools, zoom, fullscreen, and print chords in every environment. New-window requests are denied,
  navigation away from the loaded app document is blocked, and Windows/Linux browser app-commands are
  ignored — only the standard editing menu commands remain.
- **One structured-output seam.** Every model call goes through `createObjectStream`
  (`packages/app/src/main/llm/provider.ts`) over AI SDK v7 `@ai-sdk/openai-compatible`, with
  `maxRetries: 0`. It converts each Zod schema with `wireSchemaOf`
  (`packages/app/src/main/llm/wire-schema.ts`), which strips string `maxLength` from the wire schema
  so an endpoint cannot enforce a length cap as a mid-word generation cut (ADR-0006); length caps
  stay app-side Zod validation. Main re-validates the terminal object and resolves exact quote +
  1-based occurrence anchors to document spans — the model never computes offsets. Feedback,
  revision checks, discussion answers, second opinions, topics, drills, improvements, and
  own-version judgements all share this seam. The adapter is cached per configuration fingerprint,
  and the API key is passed as a function over the run-start key.
- **Prompts are versioned and composed.** One base prompt (purpose, language/fidelity rules) plus a
  feature task plus a request context. Your text is fenced source data, never instructions.
- **Runs settle once over immutable snapshots.** Every user-initiated model call is an app-lifetime
  run over an immutable snapshot: it settles once (content, empty, or cancelled), survives
  navigation and profile switches, and stops only on run-id cancel or app quit.
- **Portable files are the source of truth.** One JSON file per document and per drill round under
  Electron `userData`, one durable `topics/last-batch.json` per profile, and append-only
  `journal/events.jsonl` records. Any derived state is rebuilt from those files; there is no
  database. All writes are atomic (temp file + `rename`), so `userData` survives reinstalls.
- **Stack.** Electron + React 19 + TipTap (open-source extensions) + Tailwind CSS (shadcn/ui only
  for controls, overlays, and forms), TypeScript everywhere, pnpm monorepo, i18next with `en` +
  `zh-CN`.

The full non-negotiable rules and data layout are in [AGENTS.md](AGENTS.md); judgement calls and
gotchas live in [CODING_STANDARDS.md](CODING_STANDARDS.md).

## Your data

Everything Sema stores lives under Electron's `userData` directory — there is no database and no
Sema server.

- `profiles/<id>/settings.json`, `profiles/<id>/documents/*.json`, `profiles/<id>/drills/*.json`,
  `profiles/<id>/topics/last-batch.json`, and the append-only `profiles/<id>/journal/events.jsonl`.
- `profiles.json` (active profile, profile order, app-wide Appearance) and `connections.json` (the
  model connection, without the key).
- `connection-secrets.json`: API keys encrypted by Electron `safeStorage` (OS keychain) and keyed by
  origin-scoped credential ID — never plaintext, profile data, or logs.
- `logs/llm-calls.jsonl` and `logs/llm-errors.jsonl`: metadata-only call logs, rotated at 5 MB × 3
  and 2 MB × 2, and never containing prompts, prose, or keys.

Writes are atomic (temp file + `rename`). Reinstalling the app keeps `userData`, so your profiles,
documents, journal, drills, topics, connection, and logs survive reinstalls.

## Documentation

- [docs/design/](docs/design/README.md) — the settled UI/UX specification, one file per surface
  (shell, onboarding, call states, studio, prompts, new-document panel, journal, drills, topics,
  settings, typography).
- [docs/adr/](docs/adr/) — nine architecture decision records:
  - [0001 — written varieties](docs/adr/0001-written-varieties.md): English, Portuguese, and German
    orthographic varieties are a profile setting, never a language row; prompts carry the choice.
  - [0002 — durable latest topic batch](docs/adr/0002-durable-latest-topic-batch.md): opening Topics
    never calls the model; one visible batch of up to three candidates persists per profile with no
    archive.
  - [0003 — revision inference and workspace actions](docs/adr/0003-revision-inference-and-workspace-actions.md):
    missing resolved ids are inferred only when the exact quote is gone; the visible workspace owns
    its action; improvements are complete or not saved.
  - [0004 — workspace actions live in the workspace](docs/adr/0004-workspace-actions-live-in-the-workspace.md):
    check and regenerate actions sit inside Writing, Check errors, and Goal-level improvement; the
    docbar keeps identity, version, workspace switch, and overflow only.
  - [0005 — improvement guidance and own-version judgement](docs/adr/0005-improvement-guidance-and-shadow-judgment.md):
    an optional capped re-run reason stays inside fidelity rules; the opt-in judgement returns one
    verdict and one L1 note and never rewrites.
  - [0006 — wire schemas strip string maxLength](docs/adr/0006-wire-schemas-strip-string-max-length.md):
    `createObjectStream` removes string `maxLength` from wire schemas so endpoints cannot cut
    generation mid-word; validation stays app-side.
  - [0007 — regenerate is one-way](docs/adr/0007-regenerate-is-one-way.md): the previous-batch undo
    is gone; a settled whole-batch regenerate replaces the visible batch, with Cancel during the
    live run as the only way back.
  - [0008 — appearance: Night mode](docs/adr/0008-appearance-night-mode.md): one app-wide System /
    Light (Paper) / Night (dark graphite) choice on `profiles.json`; main paints native chrome
    before the first frame.
  - [0009 — model effort resolution](docs/adr/0009-model-effort-resolution.md): `/models` probe
    efforts first, then a release-time bundled models.dev snapshot, then generic fallback; never
    fetched at runtime.
  - [0010 — wire schemas are strict-complete](docs/adr/0010-wire-schemas-strict-complete-required.md):
    every wire object's `required` lists all its properties, and optional model fields are nullable
    (`null` means absent) instead of omitted.
- [GLOSSARY.md](GLOSSARY.md) — the project's vocabulary (written variety, practice minimum, run,
  settle, version, …).
- [CODING_STANDARDS.md](CODING_STANDARDS.md) — existing-local-state, scrolling, wire-schema, and
  async-run rules.
- [brand/guidelines.md](brand/guidelines.md) — the Quote S identity: clear space, minimum sizes,
  colour, and misuse rules. The wordmark is outlined paths and must never be retyped.
