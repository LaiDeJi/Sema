# 0009 — Model reasoning efforts: probe first, then a bundled models.dev snapshot

- Status: accepted
- Date: 2026-12-19

## Context

The Settings effort picker used a small hand-written table (`gpt-5`, `o3`,
`gpt-4o`, …) keyed by bare model id. It went stale immediately: new models
got the generic list, gateway-prefixed ids (`openai/gpt-5` via OpenRouter)
missed entirely, and declared sets such as `none`-inclusive lists were
unreachable. OpenCode learns each model's effort options from the models.dev
catalog. Sema needs the same learning without becoming a catalog client: the
endpoint-research note rejected opencode's full 8.9 MB snapshot plus its
refresh host (`docs/research/ai-endpoint-presets.md` §10) as wrong for one
configured endpoint, and AGENTS.md rule 1 forbids hosted components.

## Decision

1. **Scope is effort ids only.** The picker offers declared effort ids,
   including `none` where declared (translated 无 / None). The `default`
   sentinel is never offered — the picker's empty choice already means
   provider default. No toggle or budget-token controls and no full
   provider/modifier variants are added; toggle/budget-only models simply
   have no effort options. The existing advanced `providerOptions` JSON
   stays the escape hatch, with no new settings UI or user-persisted fields.
2. **A bundled, release-time snapshot is the catalog source.** A maintainer
   script (`scripts/sync-model-efforts.ts`, run with `node` like the other
   scripts) filters `https://models.dev/api.json` (MIT) down to what Sema
   consumes — the reasoning flag, declared effort values, and an explicit
   canonical id when present — interns the deduplicated effort sets, and
   writes `packages/shared/src/model-effort-snapshot.ts` with source,
   generation date, license, and attribution. The app never fetches
   models.dev at runtime and keeps no refresh host. This filtered offline
   snapshot is the agreed, narrow exception to the research note's rejection
   of the full catalog plus refresh host; the rejection itself stands.
3. **Resolution precedence, with connection context**
   (`resolveModelEffortCapability` in `packages/shared/src/model-efforts.ts`):
   endpoint-reported efforts for the exact model id; an exact
   provider-scoped snapshot entry, where the provider identity derives from
   the connection's base URL through its preset row (local presets and
   custom proxy hosts derive none); an unambiguous canonical
   (`provider/model`) snapshot match; an unambiguous bare model-id match;
   then the generic low/medium/high fallback. Conflicting snapshot entries
   fall back rather than guess — bare `gpt-5`, whose providers disagree, is
   the standing example. Known non-reasoning models hide the picker, as do
   toggle/budget-only models (an explicit empty capability); unknown models
   keep the fallback and any provider-defined effort id verbatim.
4. **Endpoint-reported efforts are learned from the probe and persisted.**
   The `/models` parser records an effort list only when a response
   explicitly provides one — OpenRouter-style `reasoning.supported_efforts`
   first, then generic `supported_efforts` / `reasoning_efforts` / `efforts`,
   nested `capabilities.reasoning`, and models.dev-style `reasoning_options`
   effort values. Null, absent, malformed, or boolean-only `reasoning`
   fields are unknown; no list is inferred from a flag. The map persists as
   the optional `efforts` field inside `modelCatalog` in
   `connections.json`, sanitized and bounded (≤1000 models, ≤16 ids each,
   ≤64 chars per id), under the catalog's existing evidence: a fresh probe
   wins for efforts exactly as for models, and silence replaces an older
   map. Records saved before the field existed load unchanged. Settings
   already force-refreshes the catalog on open, which is the refresh path;
   catalog writes flow through save, catalog sync, and the cache channel.
   `测试连接` remains a stamp-only operation and does not rewrite the
   catalog.
5. **Model switches judge efforts with the same resolver.**
   `effortFitsModel` and the form's `normalizeDraftEffortForModel` take the
   connection context (draft base URL plus endpoint efforts), so switching
   to a model that does not declare the saved effort clears it back to the
   provider default, whichever tier decided. Onboarding is unchanged: the
   effort picker remains Settings-only.

## Consequences

- The shared bundle carries a ~600 KB generated data module. It is excluded
  from Prettier (`.prettierignore`); refreshes are release-time maintainer
  acts reviewed as diffs, and a shape test guards the table's invariants.
- A stale snapshot can only narrow or widen the offered ids for models the
  endpoint does not describe efforts for; endpoint-reported efforts and the
  fallback bound the damage, and `providerOptions` JSON remains the manual
  override.
- Bare ids whose snapshot entries conflict lost the old hand table's
  guesses (e.g. `gpt-5` minimal): ambiguous means fallback, by design.
- Switching models can now clear a saved effort based on snapshot or
  endpoint data the user did not type; the picker's provider-default empty
  choice is the visible result, never a silent rewrite of other options.
