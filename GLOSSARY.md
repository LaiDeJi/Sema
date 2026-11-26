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

The model and reasoning effort a writing's next feedback run uses. The app has
one connection-level default model; a document may override that model and may
set an effort of low, medium, or high. Absent overrides fall back to the
connection and the provider's own default. These choices belong to the writing,
not to the profile or the learner's level.

Code: `DocumentMeta.modelId`, `DocumentMeta.effort`, `DocumentRunSettings`.
UI: "App default" / 应用默认 and "Reasoning effort" / 推理强度.

## Mixed-variety issue

An LLM-generated feedback issue for text that mixes conventions of another
variety into the profile's chosen one, e.g. "colour" under an `en-US` profile.
It is an ordinary issue with an explanation in the learner's L1 — never a
separate taxonomy or a rule.
