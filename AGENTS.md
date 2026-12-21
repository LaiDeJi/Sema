# AGENTS.md — Sema

## What Sema is

Sema is a local-first Electron app for improving writing in a target language.
Browser-like local profiles each carry a first language (L1), one target
language (plus optional **written variety**), UI language (`en` or `zh-CN`),
self-selected goal level, and writing scenarios.

Loop: write (free draft or generated/own **topic**, saved as a practice document;
the topic's **model text** is the studio's fourth tab, ADR-0011) →
**correctness** feedback (quoted issues, L1 explanations, informative
`estimatedLevel`, appended to the profile's mistake **journal**) or **goal-level
improvement** (complete exemplar + L1 teaching notes + session-only own-version
rewrite; writes no issues or journal events) → journal stats → **drills** (LLM
turns real past journal sentences into rewrite rounds) → **topics** (fresh
prompts shaped by profile + top categories). Keep drills and topics separate.

## Non-negotiable rules

1. **Local-only; Electron main is the backend.** Keep all state and privileged
   work on device — no servers, accounts, sync, telemetry, or hosted components.
2. **Privileged work stays in main.** Route file I/O, secrets, and LLM calls
   through typed IPC (`window.sema`, contract in `packages/shared`). ESLint bans
   Node built-ins and `electron` in `packages/shared` and the renderer — route
   through main rather than disabling the rule.
3. **BYOK in `safeStorage` only.** Encrypt API keys via Electron `safeStorage`
   in `connection-secrets.json` — never plaintext, profile data, or logs.
4. **Portable files are the source of truth.** Store one JSON file per document
   and drill round, and append-only records in `journal/events.jsonl`; write
   atomically (temp file + `rename`). Any index is derived and rebuildable —
   never the only copy.
5. **Suggestions are copy-only.** Show fixes and goal-level exemplars as
   copyable suggestions; never auto-apply rewrites or silently edit the draft.
6. **Explanations in L1; free-form categories.** Prompts take the profile's L1,
   target language, variety, and goal level; error categories are LLM-generated
   per language pair — never hard-code a grammar taxonomy.
7. **Out of scope for v1:** sync, collaboration, SRS scheduling, offline/local
   models, telemetry, code signing, QR pairing/companion mode.

## Workspace & UI (settled)

- **`packages/shared`:** portable types, Zod schemas, versioned prompt builders
  (`composePrompt` / `sourceBlock` in `src/prompts/contract.ts`, fencing learner
  prose as task data), and IPC contract. Plain TypeScript + Zod only (web and
  React Native portable), bundled from source into main and preload by
  `electron-vite` with no separate build step.
- **`packages/app`:** `src/main` (`node:fs/promises` + `safeStorage` + AI SDK
  v7, no ORM or storage abstraction), `src/preload` (`window.sema`), and
  `src/renderer` (React + open-source TipTap extensions only, no paid Pro).
  Packaged with `electron-vite` + `electron-builder`.
- **Paper theme & scroll:** Design tokens — Paper (light) and Night
  (`[data-appearance-scheme='night']`, app-wide `appearance` on `profiles.json`,
  ADR-0008) — and the scroll contract live in
  `packages/app/src/renderer/src/styles.css`. Both document roots stay
  `overflow: clip`; surfaces scroll in inner columns with Paper's single global
  slim scrollbar (or `.quiet-scroll`) — never `scrollbar-width: auto` or an
  OS-default scrollbar. Check the `styles.css` scroll comments before adding a
  scroll container. Use Tailwind CSS + shadcn/ui (Radix) for controls, overlays,
  and forms only; hand-build core writing and feedback surfaces on Paper tokens,
  never shadcn defaults.
- **i18n & brand:** UI chrome uses i18next (`en` + `zh-CN`, profile-scoped with
  English fallback), separate from L1 model prose and target quotes. Render the
  outlined Sema wordmark/symbol via `components/brand/brand-lockup.tsx` (never
  retype the wordmark); rules live in `brand/guidelines.md`, packaged icons in
  `packages/app/build/`.

## Data layout (under Electron `userData`)

    profiles/<id>/
      settings.json          # L1, target, written variety, UI language, level, scenarios
      documents/*.json       # meta + working TipTap draft + immutable review/improvement versions
      drills/*.json          # one completed drill round record per file, local only
      topics/last-batch.json # durable latest visible topic batch; no archive
      topics/model-texts/<sha256(topicKey)>.json # one durable model text per topic (ADR-0011)
      journal/events.jsonl   # append-only issue, revision, retraction, level, exclusion events
    profiles.json            # active profile id, profile order, app-wide appearance (ADR-0008)
    connections.json         # one app-level model connection (no secret)
    connection-secrets.json  # safeStorage ciphertext keyed by origin-scoped credentialId
    logs/llm-calls.jsonl     # global run metadata, 5 MB × 3 rotated (never prompts, prose, or keys)
    logs/llm-errors.jsonl    # global failure metadata, 2 MB × 2 rotated

**Existing local state:** Reinstalls keep `userData`. Any persisted-shape change
must reconcile legacy data on read or startup migration and ship a regression
test seeded with the pre-change shape (`CODING_STANDARDS.md`).

## LLM layer & runs

- **Providers & presets:** Any OpenAI-compatible endpoint is first-class, backed
  by AI SDK v7 (`ai` + `@ai-sdk/openai-compatible`, major-pinned) with one
  cached `createOpenAICompatible` instance per config fingerprint in
  `src/main/llm/provider.ts` (`apiKey` passed as a function over the run-start
  key). Presets declare display name, `kind` (`cloud` | `local` | `custom`),
  base URL, and required per-run headers (e.g. OpenCode Go's
  `x-opencode-session`); only `local` and `custom` show or edit the URL —
  `cloud` presets own and hide theirs. Model lists fetch `/v1/models` with
  manual model-ID fallback. Quirky endpoints use data fields (`headers`,
  `requestBody`, `providerOptions`) plus a `quirks` selector in `src/main` (no
  `transformRequestBody` in the shared contract; don't fork the adapter).
  Reasoning-effort options resolve endpoint-reported (`/models` probe) first,
  then the bundled models.dev snapshot generated at release time by
  `scripts/sync-model-efforts.ts` — never fetched at runtime (ADR-0009).
- **Structured-output seam (`createObjectStream`):** Route every model call
  through `createObjectStream` (`src/main/llm/provider.ts`, `maxRetries: 0`),
  which strips string `maxLength` via `wireSchemaOf` (`src/main/llm/wire-schema.ts`)
  so endpoints cannot enforce it as a mid-word generation cut (ADR-0006). Keep
  length caps as app-side Zod validation, and drop or reject model strings
  exactly at cap.
- **Anchoring & runs:** Issues return an exact quote + 1-based occurrence; main
  resolves spans (models never compute offsets), and `estimatedLevel` stays
  informative only. Every user-initiated model call is an app-lifetime **run**
  over an immutable **snapshot**: it **settles** once (content, empty, or
  cancelled), survives navigation and profile switches, and stops only on run-id
  Cancel or app quit.

## Verification & review gates

    pnpm dev                         # Electron app via electron-vite (renderer HMR)
    pnpm typecheck                   # tsc across packages/ and scripts/
    pnpm test                        # vitest across packages/shared and packages/app
    pnpm lint                        # type-checked ESLint + import-boundary rules
    pnpm format                      # Prettier write (pnpm format:check in CI)
    pnpm build                       # main, preload, renderer → packages/app/out
    pnpm --filter @sema/app package  # electron-builder --dir → packages/app/release

CI (`.github/workflows/ci.yml`) runs `typecheck`, `test`, `lint`,
`format:check`, and `build` on every push and PR. Enable the staged-file
formatting hook once per clone with `git config core.hooksPath .githooks`.

**Pre-push review gate:** Before pushing any diff that changes code to `main`,
run the two-axis `code-review` skill — **Standards** against
`CODING_STANDARDS.md` (judgement calls) and **Spec** against the originating
GitHub issue or `docs/design/` spec — and resolve its findings first. Docs-only
diffs and an explicit user waiver skip it.

## Agent skills

### Issue tracker

GitHub Issues in `LaiDeJi/Sema` via `gh` (sub-issues, native `blocked_by`
dependencies, wayfinder maps). Read when working with issues. See
`docs/agents/issue-tracker.md`.

### Triage labels

Canonical roles: `needs-triage`, `needs-info`, `ready-for-agent`,
`ready-for-human`, `wontfix` (omitted on wayfinder issues). Read when triaging
or labelling issues. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` and `docs/adr/`. Read before naming domain
concepts or changing settled decisions; surface ADR conflicts explicitly. See
`docs/agents/domain.md`.

### Design specs

Settled UI, run-state, prompt, and per-script typography specs per surface. Read
when changing or `Spec`-reviewing a surface or prompt. See
`docs/design/README.md`.

### Smoke harness

CDP scripts (`scripts/smoke-*.ts`) and local mock servers driving the real
Electron app outside CI. Run alongside `pnpm test` when changing shell/scroll
geometry, focus/IME, app-lifetime runs, or restart persistence. See
`docs/agents/smoke-harness.md`.
