# 0001 — Written varieties are a profile setting, never a language row

- Status: accepted
- Date: 2026-11-24

## Context

Languages are not uniform: US and UK English spell "color" and "colour",
Swiss German writes "Strasse" where Germany writes "Straße", and Brazilian and
European Portuguese still disagree on some spellings after the 1990 orthographic
agreement. A reviewer that does not know which system the learner writes in will
mark correct words wrong or let wrong ones pass.

Sema already models one kind of split at the language level: 简体中文 and
繁體中文 are separate `LanguageId` rows (`zh-Hans` / `zh-Hant`) because their
script, prose font stack, input method, and level framework all differ. That
split must stay a row — a script is not a dialect.

The remaining splits vary in kind:

- **Orthographic** — regionally standardized spelling and punctuation
  (US/UK/CA/AU English; PT/BR Portuguese; DE/AT/CH German).
- **Vocabulary and grammar drift** — Mainland vs Taiwan vs Hong Kong Chinese,
  Québec French, Flemish Dutch, Latin American Spanish. Real, but not a clean
  binary spelling system, and a red underline on a valid regional word teaches
  the wrong thing.
- **Spoken variety** — Cantonese, regional Arabic, and similar. Out of scope for
  a writing app.

Every serious checker surveyed (Grammarly, ProWritingAid, Trinka, QuillBot,
LanguageTool, DeepL Write) makes the orthographic variety an explicit user
choice, never an inference: correctness is intent. LanguageTool curates exactly
the orthographic splits (English ×6, German ×3, Portuguese ×4, Catalan-Valencia);
DeepL Write splits only en-US/en-GB and pt-BR/pt-PT. Word and LanguageTool flatten
locales into their pickers because for them the picker _is_ the check action;
dedicated writing tools put the dialect beside the language instead.

## Decision

1. **A written variety is a profile setting, not a language row.** `LanguageId`
   stays the identity that levels, topics, drills, stats, and prose typography
   key off. `targetLanguage` remains `en`; the variety is stored beside it.
2. **One optional field: `targetVariety`**, a BCP-47 tag (`en-GB`, `pt-BR`,
   `de-CH`) in `settings.json`. Absent means the language's default variety —
   `en-US`, `pt-BR`, `de-DE` — so settings files written before varieties
   existed parse and review unchanged.
3. **Curated per language, where orthography actually splits.** v1 ships
   English (US default, UK, CA, AU), Portuguese (BR default, PT), and German
   (DE default, AT, CH). Every other language in the catalog has no variety
   list and no picker row. Unmapped varieties ride the nearest curated one:
   Indian English → UK, Angolan/Mozambican Portuguese → PT, New Zealand
   English → AU.
4. **The UI label is "Dialect" (方言); the code word is variety.** Users know
   "dialect" from other checkers; the domain term stays precise.
5. **Prompt context, not a rule engine.** The feedback and topic-generation
   prompts name the variety. Feedback declares its spelling and punctuation
   correct and asks the model to report mixing of another variety as an ordinary
   issue with an L1 explanation. Topic generation applies the same variety to
   every title, prompt, and example opening; there is no spelling post-check.
   Feedback's mixed-variety issue category is LLM-generated like every other
   category and rides the existing journal pipeline — no taxonomy, no
   per-variety rules, no new IPC.
6. **Changing the practice language resets the variety** to the new language's
   default; the variety is editable in profile settings through
   `profile:update` (`null` resets to default).

## Consequences

- Feedback, drills' source sentences, journal entries, and topic dedupe keys all
  keep language-level keys; the feedback and topic-generation prompts change,
  and the resolved variety is recorded on the batch basis for display and
  invalidation.
- Vocabulary-drift languages (Chinese regional wording, Québec French, Flemish
  Dutch) get no setting and no special prompt: a wording that is standard
  somewhere is not reported as an error. If a later need is genuinely
  orthographic, it arrives as a `varieties` entry on the existing language —
  the same `Picker`, no new plumbing.
- Any language whose variation is script or a separate written standard
  (Norwegian Bokmål/Nynorsk, Serbian Cyrillic/Latin, Hindi/Urdu) arrives as its
  own language row, Chinese-style.
- The survey behind this decision (app-by-app comparison, primary sources) is
  conversation material, not committed docs.
