# Glossary

Terms this project uses in code, prompts, and UI. When a word here has a
definition, use it — the code, the copy, and the ADRs all lean on these.

## Written variety

A regionally standardized written form of one language, differing in spelling
and punctuation conventions: US/UK/Canadian/Australian English, Brazilian vs
European Portuguese, the German of Germany/Austria/Switzerland. Stored per
profile as `targetVariety`; absent means the language's **default variety**
(first in the curated list: `en-US`, `pt-BR`, `de-DE`). Feedback and generated
topic prose follow it. See ADR-0001.

Code: `variety`, `VarietyId`, `varietiesFor(language)`.
UI: "Dialect · English" / 方言 · English.

## Practice minimum

The per-document minimum length Sema recommends before feedback is available. It
comes from a framework-based Sema suggestion or a user's custom value, is
independent of the profile level, and is not an official CEFR or exam
requirement. Chinese and Japanese label characters 字; Korean labels them 자.

Code: `practiceMinimums`, `suggestedPracticeMinimum`, `targetWords`.
UI: "{{level}} 推荐 · N" / "{{level}} recommendation · N", with `自定义字数` /
`Custom length` for an override.

## Script row

A separate `LanguageId` for a language split that is not orthographic — a
different script or standard: 简体中文 (`zh-Hans`) vs 繁體中文 (`zh-Hant`).
Script rows carry their own prose stack, unit, and level framework, so they are
never modeled as varieties.

## Dialect (avoid in code)

In UI copy, "dialect" means a written variety, matching what checkers like
Grammarly call it. In code and ADRs, say **variety**: spoken dialects
(Cantonese, regional Arabic) are out of scope for practice writing and must not
be confused with the setting.

## Run configuration

The model and reasoning effort a feedback run uses. Both are one app-wide
default shared by every profile: the connection's `modelId` and its
`providerOptions.reasoningEffort`. Main reads them at run start, so any saved
draft uses the current Settings values on its next review. A settled version
keeps the values it actually ran with as `model` / `effort` provenance; provider
effort ids are carried verbatim. A draft does not own either choice. Legacy
document `meta.modelId` / `meta.effort` keys are ignored on read and dropped by
the next atomic save.

Code: `ConnectionRecord.modelId`, `ConnectionRecord.providerOptions.reasoningEffort`,
`connectionRunConfiguration`, `modelEffortCapability`, `DocumentVersion.effort`.
UI: "Model" / 模型 and "Reasoning effort" / 推理强度 in Settings, with
"Provider default" / 服务商默认 as the empty choice.

## Model effort capability

Which reasoning-effort ids a model declares, resolved with connection
context: efforts the endpoint itself reported on a `/models` probe first,
then the bundled models.dev snapshot (release-time generation, never fetched
at runtime) by derived provider, then an unambiguous canonical or bare
model-id match, then the generic low/medium/high fallback. Conflicting
snapshot entries fall back rather than guess. Only effort ids are modeled —
`none` included where declared, `default` never offered — and toggle or
budget-token controls stay out of scope. A known non-reasoning or
toggle/budget-only model has an explicit empty capability and hides the
picker; an unknown model keeps the fallback. Endpoint-reported efforts
persist, bounded, as `efforts` inside the connection's `modelCatalog` under
the catalog's existing evidence; records without the field read as unknown.
See ADR-0009.

Code: `resolveModelEffortCapability`, `sanitizeEndpointEfforts`,
`endpointEffortsFromEntries`, `MODEL_EFFORT_SNAPSHOT_META` in
`packages/shared`; generator `scripts/sync-model-efforts.ts`.

## Inferred resolution

A prior correctness issue that the revision output did not list as resolved but
whose exact quote no longer occurs anywhere in the current text. Main treats it
as resolved, because the learner visibly fixed it; an issue whose quote still
occurs must be listed or re-quoted. A re-quoted issue without `priorIssueId`
keeps its prior id. See ADR-0003.

Code: `revisionIssues` in `src/main/feedback/run-controller.ts`.

## Prompt contract

One versioned base prompt plus a feature task and a request context. The base
carries Sema's purpose, learner preferences, and shared language/fidelity rules;
the feature adds its requirements, sources, output shape, and limits; the request
carries document-specific data and fenced source text. Source prose is data, not
instructions, and never enters the base.

Code: `PROMPT_VERSION`, `composePrompt`, `sourceBlock` in
`packages/shared/src/prompts/contract.ts`. See [docs/design/prompts.md](docs/design/prompts.md).

## Goal level

The one level selected for a profile: the level the learner wants to write
at. It is the overarching level term — feedback, model texts, topics, and
drills follow it. It is distinct from an informational estimate of where a
single essay currently reads, which never changes the goal level on its
own.

## Goal-level improvement

The studio's second writing mode: one complete model text at the profile's
goal level plus a list of teaching notes in the learner's L1,
ordered by where each discussed change appears in the improved essay. It never
carries issues, never writes the draft, and never files a journal event. The mode
value and stored payload key are `improvement`; the model output field is
`improvedText`.

Code: `buildImprovementMessages`, `ImprovementOutputSchema`, `ImprovementSchema`,
`applyImprovement` in `src/main/documents/document-store.ts`, and
`orderImprovementNotes` in `packages/shared`. See
[docs/design/feedback-studio.md](docs/design/feedback-studio.md).

## Incomplete improvement

A stored goal-level model that fails the shared completeness guard — for
example, a severe unit collapse, an implausible output length, or a note quoting
absent text. Paragraph arrangement is not part of the guard: a full-length model
may combine or split paragraphs. New incomplete improvements are rejected before
saving; existing ones stay in history, remain readable, disable Copy, and offer
regeneration. The source document is never rewritten.

Code: `assessImprovement` in `packages/shared/src/improvement-check.ts`. See
ADR-0003.

## Re-run reason

Optional learner-authored guidance for one goal-level re-run, shown in an inline
strip before the run. It steers tone and emphasis within the existing fidelity
rules: the prompt honors it unless it conflicts with the requirements above, and
the requirements always win (for example, guidance cannot authorize new facts).
Any language is accepted; it is trimmed to 200 characters and never
language-checked. A completed run stores the reason on its improvement payload
so the version explains why it was generated. Legacy versions omit it.

Code: `Improvement.reason`, `IMPROVEMENT_REASON_MAX_CHARS`,
`normalizeImprovementReason`, `buildImprovementMessages({ reason })`. See
ADR-0005.

## Own-version rewrite (自己写一遍)

The improvement pane's practice activity (`Write your own version` in English):
the learner writes their own goal-level version while the original and the
exemplar are hidden, may peek at the exemplar (pinned as a second column if they
want to follow along), then compares the attempt with the exemplar. The attempt
never touches the draft, becomes a document version, or enters the journal; the
latest attempt per improvement version lives in renderer session state only.
The activity's ELT pedigree is dictogloss / the Franklin method. "Shadow
rewrite" is not user-facing copy: English "shadow writer" means ghostwriter,
and shadowing is a listening/speaking term. The opt-in review is a verdict plus
one L1 note, never a rewrite.

Code: `ShadowJudgement`, `buildShadowJudgeMessages`, `shadow-session` in the
renderer; internal names use "shadow". See ADR-0005.

## Model text

The studio's fourth workspace tab (`范文`): one complete model text written
at the goal level answering a topic assignment, from the topic alone — no learner draft is an
input — with a few L1 teaching notes quoting it exactly. One durable model
per `(profileId, topic.key)` lives at
`profiles/<id>/topics/model-texts/<sha256(topicKey)>.json`; settings changes
never mark it outdated, and `Generate another` replaces it one-way. It is
read-only and copy-only, never a document version, and writes no journal
event. Typing practice against it (read → practise → peek → local compare →
optional short L1 note) is renderer session state only. See
[docs/design/model-text.md](docs/design/model-text.md) and ADR-0011.

Code: `ModelText`, `assessModelText`, `buildModelTextMessages`,
`buildModelAttemptNoteMessages`, the model-text store/run controllers in
`src/main/model-text/`; `modelText` on `window.sema`.
UI: `范文` / "Model text", `练一练` / "Practise", `偷看` / "Peek", `对照` /
"Check".

## Own topic

A learner-authored topic (`自拟题目` / "Start with my own topic") created
from the Topics page through the new-document panel: a required prompt
becomes the practice document's fixed `meta.topic` under an `own-<uuid>` key
(main-assigned, empty why-line). Only its model text regenerates; the topic
itself never edits. It counts as a topic for every rule a generated topic
satisfies (practice creation, the Model text tab, freshness keys).

Code: `OwnTopicDraftSchema`, `documents:createFromOwnTopic`.

## Mixed-variety issue

An LLM-generated feedback issue for text that mixes conventions of another
variety into the profile's chosen one, e.g. "colour" under an `en-US` profile.
It is an ordinary issue with an explanation in the learner's L1 — never a
separate taxonomy or a rule.

## Appearance

The app-wide choice of Paper variant: **Paper** (light), **Night** (the dark
Paper variant, neutral graphite), or **System** (follow the OS). One
preference covers every profile and surface; it starts as System and a manual
choice persists until changed. Night supersedes the Paper-fixed stance of
#1/#12. See ADR-0008.

Code: `appearance` on the app-level profiles record; values `system` /
`light` / `night`, absent means System.
UI: "Appearance" / 外观， with "System / Light / Night" / 跟随系统 / 浅色 / 夜间.
