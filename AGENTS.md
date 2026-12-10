# AGENTS.md — Sema

Instructions for AI coding agents working in this repository.

## What Sema is

Sema is a local-first desktop app that helps users improve their writing in a
target language. A user writes (their own text or a generated practice topic),
an LLM returns structured feedback with explanations in the user's first
language, errors are auto-filed to a per-profile mistake journal, and the
journal drives stats and revision drills.

Not Chinese-only: users create browser-like local profiles, each with its own
first language (L1), ONE target language, UI language, level band, and writing
scenarios.

## Non-negotiable rules

1. **No backend. Ever.** The Electron main process is the backend. Do not add
   servers, accounts, sync, telemetry, or hosted components.
2. **Renderer is unprivileged.** No file I/O, no API keys, no direct LLM calls
   in the renderer. Everything goes through typed IPC (contract in
   `packages/shared`).
3. **BYOK only.** Users' API keys live in Electron `safeStorage` — never in
   plaintext files, never in profile data.
4. **Portable storage first.** Documents are one file each; the journal is
   append-only event records; SQLite is only a rebuildable index — never the
   only copy of anything. All writes atomic (temp file + `rename`).
5. **Never auto-apply model rewrites.** Full rewrites are shown as copyable
   suggestions only. Feedback must never silently edit the user's text.
6. **Explanations in the user's L1.** Prompts take the profile's L1 + target
   language; error categories are LLM-generated per language pair — never
   hard-code an English-grammar taxonomy.
7. **Out of scope for v1 — do not add:** sync, collaboration, SRS scheduling,
   offline/local models, telemetry, code signing, QR pairing/companion mode.

## Stack (settled — do not relitigate)

- Electron + React + TipTap (open-source extensions only, no paid Pro).
- TypeScript everywhere; pnpm monorepo.
- `packages/shared`: types, Zod schemas, prompt templates, IPC contract.
  No Node/Electron APIs here — it must stay portable to web and React Native.
- `packages/app`: `src/main` (all privileged work) and `src/renderer` (UI).
- Renderer UI: Tailwind CSS + shadcn/ui (Radix primitives) for controls,
  overlays, and forms only. Core writing/feedback surfaces stay hand-built;
  all visual identity comes from project design tokens, never shadcn defaults.
- LLM layer: AI SDK v7 (`ai` + `@ai-sdk/openai-compatible`), main process
  only. Pin the major version. One `createOpenAICompatible` instance per
  configured provider; `apiKey` passed as a function reading `safeStorage`.
- File I/O: `node:fs/promises` + `better-sqlite3` + `safeStorage`. No ORM,
  no storage-abstraction library.
- i18n: i18next, ship `en` + `zh-CN`, profile-scoped defaults.
- Build/package: electron-vite + electron-builder; GitHub Releases +
  electron-updater.

## Data layout (under Electron `userData`)

    profiles/<id>/
      settings.json         # L1, target, written variety, UI language, level, scenarios (no secrets)
      documents/*.json      # TipTap doc + metadata (kind: free|practice, scenario, timestamps)
      drills/*.json         # one drill session record per round, local only
      topics/last-batch.json # latest visible topic batch; no archive
      journal/events.jsonl  # append-only error events
    connections.json       # one app-level model connection, no secret
    profiles.json          # active profile id + profile order + app-wide appearance (ADR-0008), no secrets
    index.db               # better-sqlite3, derived and rebuildable
    logs/llm-calls.jsonl   # global call log, 5 MB × 3 rotated (userData, not per profile)
    logs/llm-errors.jsonl  # global failure log, 2 MB × 2 rotated

Changing any on-disk shape: existing userData must be reconciled on read or
upgrade and covered by a regression fixture seeded with the pre-fix shape —
a reinstall keeps local data, so forward-only code paths are a bug. See
`CODING_STANDARDS.md`, "Existing local state".

## Provider model

Any OpenAI-compatible endpoint is a first-class provider (DeepSeek, GLM, Qwen,
Kimi, OpenAI, Ollama, ...). Presets carry a display name, a `kind`
(`cloud`/`local`/`custom`), a base URL, and — where an endpoint refuses traffic
without one — the request headers it requires (e.g. OpenCode Go's
`x-opencode-session`, sent per run); only Custom and local endpoints show and
edit the URL — cloud presets own theirs, and the summaries hide it. Model lists
are fetched from the endpoint's `/v1/models` with a manual model-ID fallback.
Quirky endpoints get the escape
hatches — `headers`, `requestBody`, and `providerOptions` as plain data, plus a
`quirks` selector naming code in `src/main` (there is no
`transformRequestBody` in the contract) — don't fork the adapter.

## Feedback contract (structured output)

All LLM feedback goes through `streamObject`/`generateObject` with Zod schemas
from `packages/shared`: issues with an exact quote and 1-based occurrence, a
free-form category, suggested fix, and explanation in L1. Main resolves quotes
to document spans; the model never computes offsets. `estimatedLevel` is
informative only — it never overrides the user's self-selected level. Wire
schemas never carry string `maxLength`: some endpoints enforce it as a
generation cap that hard-cuts text mid-word, so every structured-output call
goes through the `createObjectStream` seam in main (`llm/wire-schema.ts`),
which strips it; length caps stay app-side Zod validation (ADR 0006).

## Product loop (context for feature work)

write (own text or generated topic) → feedback → errors appended to journal →
stats (top categories over time) → drill mode (LLM turns past errors into
rewrite exercises) → topics (fresh prompts shaped by profile + journal top
categories, saved as practice documents).

Drills reuse the user's real past sentences; topics are new prompts — keep
the two features separate.

## Commands

    pnpm install                     # workspace install (pnpm 12; packageManager pinned in package.json)
    pnpm dev                         # Electron app via electron-vite (renderer HMR)
    pnpm build                       # main, preload, renderer → packages/app/out
    pnpm typecheck                   # tsc over every package and scripts/
    pnpm test                        # vitest — shared contract tests
    pnpm lint                        # ESLint (type-checked)
    pnpm format                      # Prettier write (format:check to verify)
    pnpm --filter @sema/app package  # electron-builder --dir into packages/app/release

CI runs these gates on every push (`.github/workflows/ci.yml`), and
`.githooks/pre-commit` checks formatting of the staged files — enable it once
per clone with `git config core.hooksPath .githooks`. The smoke scripts'
no-write invariants (`scripts/smoke-*.ts`) are not part of lint or CI: they
drive the real Electron app over CDP against mock endpoints (see Smoke harness
below).

Review gate before push: a diff that changes code goes through the two-axis
review (`code-review` skill — Standards and Spec) before it is pushed to `main`,
with its findings addressed first. Docs-only diffs and an explicit user waiver
skip it. The Standards axis reads `CODING_STANDARDS.md` (judgement calls);
mechanical rules live in lint and CI, not in prose.

Lint enforces two of the rules above: `packages/shared` and the renderer may not
import Node built-ins or `electron` (the renderer goes through typed IPC). Do not
weaken those rules with disable comments — route the work through the main process.

Design tokens — and the scroll system (fixed-viewport shell, the one global
slim scrollbar treatment, never an OS-default scrollbar) — live in
`packages/app/src/renderer/src/styles.css` (Paper, light + Night variants —
ADR-0008). Check
its scroll comments before adding any scroll container. `packages/shared` is consumed as TypeScript source; electron-vite
bundles it into main and preload, so there is no separate build step for it.

Brand assets live in `brand/`; the wordmark is outlined and must never be retyped.
The renderer uses `components/brand/brand-lockup.tsx`, and packaged app icons come
from `packages/app/build/`.

## Agent skills

### Issue tracker

GitHub Issues in `LaiDeJi/Sema`, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Canonical defaults: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` + `docs/adr/`, created lazily when terms or decisions actually land. See `docs/agents/domain.md`.

### Smoke harness

Development smoke scripts drive the real Electron app against mock endpoints; use them alongside, not instead of, `pnpm test`. See `docs/agents/smoke-harness.md`.
