# How Hermes Agent and opencode manage AI endpoint presets

**Research note for Sema · 2026-11-19 · branch `main`**

Scope: two agent CLIs that both claim "any OpenAI-compatible endpoint", pinned to Hermes Agent `6c1e7534ead036c471da854d8c1b168564c927c8` and opencode `c740f6dcb2805d6d627df1169c03ca792b181190` (v2.3.0). Evidence is source and in-repo docs at those commits plus the live docs pages, fetched the same day. Where docs and code disagree I follow the code. Neither app was run, so UI strings are quoted from source.

opencode now ships v2, where config moved from `provider` + `options` to `providers` + `settings`. Its in-repo v1 docs describe the old shape; `opencode.ai/docs/providers` describes the new one.

**Bottom line, in five points**

1. In both, an entry is **a name, a base URL, and a pointer to a credential**. Quirks, catalogs, and discovery live in code. Sema's `{id, name, baseUrl, modelId}` is that shape minus the credential indirection.
2. Both keep keys out of config via a separate store, and both still allow an inline key. Sema should close that hatch in the schema.
3. Hermes makes "any OpenAI-compatible endpoint" work by **probing `/models` and warning on failure**; opencode makes it work by **making you declare models**. Hermes' way matches Sema's promised manual fallback.
4. opencode's catalog is **327 providers and 10,104 models in an 8.9 MB bundled snapshot**, refreshed from `models.opencode.ai`; both the scale and the host are wrong for Sema.
5. Reusable ideas: probe and normalize the URL, store the URL that answered plus a label, key credentials by a stable id scoped to an origin, decode stored config leniently with a report.

---

## 1. What a "preset" is in each

|          | Hermes Agent                                                                                                                           | opencode (v2)                                                                         |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Where    | `~/.hermes/config.yaml`                                                                                                                | `opencode.jsonc`                                                                      |
| Endpoint | `providers.<name>:` (legacy `custom_providers:` list still read)                                                                       | `providers.<id>:` record                                                              |
| Fields   | `api`, `name`, `key_env`/`key_cmd`/`api_key`, `transport`, `default_model`, `models`, `discover_models`, `extra_body`, `extra_headers` | `name`, `env`, `package`, `canonical`, `compatibility`, `settings`, `headers`, `body` |

Hermes' list is the documented contract (`website/docs/integrations/providers.md`, "Named Custom Providers"); `config.py:975` validates the legacy list against a field allowlist. opencode's is a schema (`packages/schema/src/config/provider.ts:113`) whose `Settings` has named fields plus **an open record of arbitrary JSON** (`provider.ts:91`), so provider-package options pass through untouched. Identity is the dict key: in Hermes it may shadow a built-in name; in opencode it is the literal prefix of every model reference.

---

## 2. How secrets stay out of the entry

**Hermes** uses three stores: `config.yaml` for settings, `.env` for secrets (chmod 0600, `config.py:501`), `auth.json` for OAuth and the credential pool (`auth.py:4`). When Hermes writes a key, config gets only a reference: `model.api_key` becomes `${HERMES_MODEL_API_KEY}`.

The failure mode is what Hermes does _not_ do. An inline `api_key` still works: "Inline credentials already in config.yaml still work and are not migrated, but they are discouraged." The wrong-file mistake is stored, not rejected — a plaintext key in the file users most often back up, sync, or paste into an issue.

**opencode** keys credentials by integration id, outside config: `~/.local/share/opencode/auth.json` in v1, migrated once into SQLite in v2 (`database/migration/20260805200742_import_legacy_credentials.ts:33`).

Its wrong-file failure is worse. `settings.apiKey` is accepted because the settings record is open, and with no stored credential it is used. Once a credential exists, the resolver drops the configured key and injects the stored one (`model-resolver.ts:303`, `:418`) — so a key in config works until someone connects an account, then another key silently takes over.

Both converge on **reference in config, secret in a store, inline key tolerated**. Sema should be stricter: a schema with no `apiKey` field cannot regress.

---

## 3. Catalog versus free-form

Hermes ships 39 entries under `plugins/model-providers/` (including a `custom` placeholder) plus a registry of similar size. A simple API-key provider is one directory with `__init__.py` and `plugin.yaml`; registration then wires auth, base URL, env vars, fallback models, the CLI flag, `hermes model`, setup, aliases, and runtime resolution.

Its catalog is layered: a curated static list per provider (`_PROVIDER_MODELS`), a live `/models` fetch where available (`models.py:1731`), and models.dev for context windows and pricing.

opencode inverts this. models.dev is the catalog: 327 providers, 10,104 models, bundled at build time as an 8.9 MB snapshot and refreshed from `https://models.opencode.ai` on a five-minute TTL (`models-dev.ts:505`, `:562`). Config only adds or overrides; a new provider is a JSON block, a new runtime is a package.

Sema needs six presets, one code path, and no refresh host, so its presets should be constants — name, base URL, docs link — not catalog rows.

---

## 4. Model identity and discovery

Hermes uses `provider:model`, with a third segment for named endpoints (`/model custom:work:qwen2.5`). Aliases normalize through one table (`auth.py:1420`): `glm`, `z-ai`, `zhipu` all become `zai`; unknown providers fall through to the custom path rather than failing at parse time.

Its probe is the most reusable code in either project (`probe_api_models`, `models.py:2305`): try the URL as given, then the same URL with `/v1` added or stripped, 5 s timeout, short negative cache. It returns the ids, the URL probed, the **resolved base URL that answered**, and a **suggested alternate** when nothing did. `_model_flow_custom` saves the working URL, not the typed one (`model_setup_flows_custom.py:55`).

opencode uses `provider/model`, optionally `#variant`, parsed by `Model.Ref.parse` (`packages/schema/src/config/model.ts:30`). A malformed reference throws `Invalid model reference: {input}`; an unknown one fails with `Model not found: provider/model` (`generate.ts:206`). There is no generic `/models` discovery for custom providers: the docs say to "list its models explicitly", and only specific runtimes probe — Ollama, LM Studio, vLLM, Copilot, Azure deployments.

---

## 5. Validation and error UX

**Hermes validates before saving and never blocks.** `_probe_custom_endpoint` prints one of three outcomes: verified with a model count, verified at a _different_ URL than typed ("Saving the working base URL instead"), or:

> Warning: could not verify this endpoint via {url}. Hermes will still save it.

It then suggests the other `/v1` form and continues to model selection. `hermes doctor` repeats the probe later and maps `401`/`403` to "(invalid API key)" or "(access denied)" (`doctor_connectivity.py:177`).

**opencode validates shape, not reachability.** `/connect` checks the form (`Form.validateFields` / `validateAnswer`) and raises `Authorization failed`; the key is stored without a request, so first feedback is the first inference call. The docs' error table carries the UX, and its strings are good models for Sema: `Model unavailable: provider/model`, `Cannot initialize provider/model: NAME is required to resolve the provider endpoint`, `No model is available for session ...`.

---

## 6. Multi-provider, auxiliary models, per-task choice

Hermes is the extreme case: fallback chains, per-task `auxiliary.<task>` blocks with their own provider, model, base URL, key, and fallback chain, plus `delegation.*` overrides for subagents. Auxiliary defaults are hard-coded cheap models per provider (`auxiliary_client.py:830`), and the file warns that a missing default can make side tasks "use an expensive main model unexpectedly."

opencode is milder: a default `model`, per-agent `model`, per-agent `request` overlays, and (in v1) `small_model`, which v2 folds into `agents.title.model` (`config/normalize.ts:137`).

**Both are wrong for Sema**: journal categories are LLM-generated per language pair and stats accumulate, so a silent fallback mid-journal changes the taxonomy while the user believes nothing changed.

---

## 7. Migration and versioning of stored presets

Hermes stamps `_config_version` and runs ordered migrations. Migration 11→12 (`config_migrations.py:151`) turns the `custom_providers` list into a `providers` dict keyed from the display name in kebab-case (falling back to the URL hostname), with `-1`, `-2` suffixes on collision, and prints one line per provider. A support floor (`SUPPORT_FLOOR_VERSION = 12`) refuses older configs with an explanation rather than migrating blind.

opencode does not mutate the file. It normalizes on read and returns typed diagnostics — `conflict`, `invalid`, `unsupported` — so an old key is reported, not fatal (`config/normalize.ts:30`). Provider ids are renamed in one function (`v1/config/migrate.ts:183`): `azure-cognitive-services` → `azure`, `google-vertex-anthropic` → `google-vertex`. `enabled_providers` / `disabled_providers` compile into ordered `policies` (`normalize.ts:405`), preserving "disabled wins".

What breaks in both: **provider ids embedded in other strings**. Every saved `provider/model` and agent override is a foreign key into the provider map. Sema has no cross-references to break, but its `id` will outlive a rename and it has no version stamp.

---

## 8. Import and interop

Hermes' `import-agent` (an official plugin, via `hermes setup` or `hermes migrate`) reads `~/.claude`, `~/.codex`, `~/.cursor`, `~/.openclaw`, and others. A per-item plan prints before anything is written, `--dry-run` never writes, merges dedupe, conflicts are skipped unless `--overwrite`, and a digest manifest re-imports only what changed.

Most importantly, **credentials are never imported**: `~/.claude/.credentials.json`, `~/.codex/auth.json`, and `~/.cursor/cli-config.json` are not read, and secret-looking env vars and headers are stripped and listed. The exception is OpenClaw, behind `--migrate-secrets`.

Sema has nothing to import in v1; the transferable piece is the posture — preview, per-item report, strip secrets. opencode's equivalent is `auth login` plus `auth export` / `auth import` between machines.

---

## 9. What Sema should change

Five changes, in order. All stay inside `packages/shared` plus the main-process provider module; none adds a service.

**9.1 Record what answered.** Add three optional fields to `ProviderConfigSchema`: `modelLabel` (editable display name defaulting to `modelId`), `resolvedBaseUrl` (the URL that actually served `/models`), and `verifiedAt` (ISO timestamp, null until verified). Hermes re-derives the model list on every picker build, with a one-hour disk cache, because no entry stores a URL or label; opencode stores `name` and `limit` per model. Sema has neither, so its settings screen cannot say whether the endpoint ever worked.

**9.2 Keep quirks in code; let the profile carry a selector.** `AGENTS.md` promises `headers`, `transformRequestBody`, and `providerOptions`, but JSON cannot hold a function and `packages/shared` must stay portable. Both projects put the quirk in code and point at it. Sema should add `headers` and `requestBody` as data and replace `transformRequestBody` with `quirks: z.enum([...]).optional()` naming a function in `src/main`.

**9.3 Normalize and probe in a fixed order, never blocking save.** Trim and strip trailing slashes; reject a path ending in `/chat/completions` or `/models`; `GET {base}/models` with the key, 8 s timeout; on failure retry the `/v1` alternate once. Branch the result: `401`/`403` → "The endpoint rejected this key"; `404` → "No `/models` here — try {alternate}"; `200` with an empty list → "Connected, but no models are listed; enter an ID"; network error → save as unverified. Write `resolvedBaseUrl` and `verifiedAt`. Hermes' warn-but-save rule suits an offline-first app.

**9.4 Key the credential by a stable id scoped to an origin.** Add `credentialId: z.string()` (generated once, never derived from the URL) and store the secret as `provider:<profileId>:<credentialId>` in `safeStorage`. On any edit changing scheme, host, or port, do not reuse the old secret — prompt and say why. Hermes enforces this with `same_base_url_origin` and its "not sent to {new_origin}" message; Sema's key-per-profile shape has the leak that rule prevents.

**9.5 Decode leniently and stamp a version.** Add `schemaVersion` to the profile settings and make the loader drop unknown keys with a recorded warning rather than failing the profile. opencode's `conflict | invalid | unsupported` diagnostics are the model: a removed field should read as "no longer used", not as a corrupt profile. Pair that with six preset constants in `packages/shared` — `{id, name, baseUrl, docsUrl}` — and keep `modelId` free text with `/v1/models` results as suggestions. Presets should never carry a model: names churn faster than app releases.

---

## 10. What Sema should deliberately not copy

**The catalog and its host.** opencode's 8.9 MB snapshot, 327 providers, and `models.opencode.ai` refresh suit a tool that supports everything; they are a liability for one configured endpoint, and the refresh host is a hosted component rule 1 forbids. The same applies to `.well-known/opencode`, which lets a server deliver a `remote_config.url`.

**Multi-wire adapters and credential minting.** Hermes carries `chat_completions`, `codex_responses`, `anthropic_messages`, OAuth device flows, and `key_cmd` (run a shell command, parse a token, cache it). Each is a second code path Sema excludes: OpenAI-compatible only, no adapter forks, keys in `safeStorage`. `key_cmd` runs a user-supplied command on every refresh — reasonable for an agent, not a desktop writing app.

**Fallback chains and per-task routing.** Covered in §6: a silent substitution would invalidate the journal's category history.

---

## 11. Where the two disagree, and which side to take

**Catalog authority.** Hermes probes the configured endpoint first and treats models.dev as metadata fallback; opencode treats models.dev as the catalog and asks custom providers to declare models. Take Hermes: the endpoint is the only authority on what it serves.

**When to validate.** Hermes probes before saving and warns; opencode validates the form and discovers problems at first inference. Take Hermes, with one change: make "unverified" a first-class state with a timestamp, not a console warning.

**Secrets in config.** Both tolerate an inline key. Sema should not: no `apiKey`, no `keyEnv`, no `{env:}` resolver in the profile, because `safeStorage` is OS-backed and a schema can make the key unrepresentable rather than merely discouraged.

---

Evidence: Hermes at `6c1e7534` — `providers/base.py`, `hermes_cli/{auth,config,config_providers,config_migrations,models,doctor_connectivity}.py`, `hermes_cli/model_setup_flows{,_custom}.py`, `agent/auxiliary_client.py`, `plugins/model-providers/`, and `website/docs/{developer-guide/adding-providers,integrations/providers,user-guide/configuration,user-guide/configuring-models,user-guide/import-from-other-agents}.md`. opencode at `c740f6dc` — `packages/schema/src/config*.ts`, `packages/core/src/{config/normalize.ts,models-dev.ts,model-resolver.ts,generate.ts}`, `packages/core/src/v1/config/`, `packages/core/src/database/migration/`, and `opencode.ai/docs/{providers,config}`.

Unverified: (a) whether v2 stores credentials encrypted at rest in SQLite — I read the migration and schema, not the column type or key management; (b) that no key-verification request exists anywhere in opencode's connect path — a negative result from the code I read, not a proof; (c) exact UI wording in either app, since neither was run.
