# Typography

Source: [#8](https://github.com/LaiDeJi/Sema/issues/8), built on the script-pair
research in [#6](https://github.com/LaiDeJi/Sema/issues/6). Cross-references:
#3 (language pickers and profile L1/target), #7 (studio prose and cards), #9
(journal prose and L1 explanations), #10 (drill sentences).

## Scope

This is the prose typography policy for the target language and for L1 feedback
content. It covers per-script stacks, metrics, Han–Latin spacing, quotes and
punctuation, and the RTL posture. UI chrome stays on the Inter family; the
policy does not introduce a second UI typeface (#8).

## Binding facts from the research

- Chromium matches `font-family` per character, then falls back by platform
  table. On Windows, Cyrillic and Greek fall back to Times New Roman and Hebrew
  to David/Segoe UI. Every target script must therefore be named explicitly in
  the stack (#6).
- The current build imports only Inter's Latin subsets (`main.tsx`), so
  Cyrillic/Greek prose is not Inter; importing the full weight files fixes it
  (#6).
- The current `'PingFang SC', 'Microsoft YaHei'` stack is a Traditional-Chinese
  bug: `PingFang TC` / `Microsoft JhengHei` are the right names, and SC and TC
  must never share a stack (#6).
- Line-height is always unitless (#6, #8).
- CJK needs `text-autospace: normal` (Chromium's shipping initial value is
  `no-autospace`), `line-break: strict`, and `text-align: start`. Chromium does
  not support `hanging-punctuation` (#6, #8).
- Smart quotes are per-language, never one global toggle (#6, #8).
- RTL as a target language is estimated at 8–12 dev-days (per-block direction,
  bidi-caret QA, native review) versus 1–2 days for RTL only as an L1 display
  language. The settled v1 posture is target-out / L1-display-in, while logical
  CSS properties and profile-derived `lang`/`dir` land from day one (#6, #8).

## Per-script stacks and metrics

One stack and one metric set per target language; prose `lang` derives from the
profile, never hard-coded (#8).

| Script                   | Stack                                                                     | Size / leading |
| ------------------------ | ------------------------------------------------------------------------- | -------------- |
| Latin · Cyrillic · Greek | Inter, -apple-system, BlinkMacSystemFont, Segoe UI, Helvetica Neue, Arial | 19 / 1.8       |
| 简体中文                 | Inter, PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans SC       | 18 / 1.85      |
| 繁體中文                 | Inter, PingFang TC, Microsoft JhengHei, Noto Sans TC                      | 18 / 1.85      |
| 日本語                   | Inter, Hiragino Sans, Yu Gothic, Noto Sans JP                             | 18 / 1.85      |
| 한국어                   | Inter, Apple SD Gothic Neo, Malgun Gothic, Noto Sans KR                   | 18 / 1.85      |
| العربية (L1 display)     | Inter, SF Arabic, Geeza Pro, Segoe UI, Tahoma, Noto Naskh Arabic          | 19 / 1.95      |
| עברית (L1 display)       | Inter, SF Hebrew, Arial Hebrew, Segoe UI, David, Noto Sans Hebrew         | 19 / 1.85      |

Inter is bundled with full subsets (400/500/600/400-italic) so Cyrillic/Greek
prose is actually Inter; SC and TC never share a stack (#8).

## Named UI chrome scale

UI chrome uses one named Inter scale instead of ad-hoc sizes; prose keeps the
per-script metrics above. The tokens are exposed as text classes
(`text-micro` … `text-section`).

| Token                  | Value  | Chrome use                                                                  |
| ---------------------- | ------ | --------------------------------------------------------------------------- |
| `--type-micro`         | 10.5px | foot-card line, metadata, small labels, count captions                      |
| `--type-label`         | 11.5px | secondary labels, hints, slow line, overflow-menu section labels            |
| `--type-caption`       | 12px   | compact metadata and captions                                               |
| `--type-small-control` | 12.5px | `Button size=sm` and other compact controls, preserving their prior density |
| `--type-control`       | 13px   | rail items, document-bar title, controls, default buttons                   |
| `--type-body`          | 14px   | panel and form body chrome                                                  |
| `--type-section`       | 20px   | section headings and the summary's primary figure                           |

Page headers keep the 22px title / 12px sub pair (#2). Shared recipes replace
repeated one-off values: `.scrim` for dimming, `.focus-ring` (2px ink outline at
2px offset, on `:focus-visible`) for keyboard focus, and `.small-label` for
tertiary micro text. `.doc-editor .tiptap` carries a visible focus ring. The one
global custom scrollbar treatment stays — slim thumb, quiet at rest, ink on
hover, no thumb at a scroll edge — with no `scrollbar-width` rule.
`prefers-reduced-motion` removes the chrome transitions and holds the run
hairline static (#2, #4). No new colours are introduced.

## Han–Latin spacing

Explicit `text-autospace: normal` on the prose root (Chromium's shipping initial
value is `no-autospace`); about 1/8 em at Han–Latin/digit boundaries, within
CLREQ's 1/4 em ceiling; never manual spaces. `line-break: strict`,
`text-align: start`, no `hanging-punctuation` (#8).

## Fix emphasis and target units

The suggested fix renders at weight 600, ink only, in every script; there is no
italic for the fix (#7, #8, #9).

Target units follow script class, not a per-language table: space-delimited
scripts count words, CJK counts `字`. This covers Arabic, Hebrew, Cyrillic, and
Greek by the same rule (#8). The language catalog admits only the scripts this
policy supports; there is no "other" escape hatch in v1. Arabic and Hebrew enter
as L1-display entries only; target RTL remains out (#3, #8).

## Quotes and punctuation

No global smart-quote toggle. Marks come from a per-language table driven by the
target language: Traditional/Japanese `「」`, Russian `«»`, Simplified curly
quotes, each Latin target its own pair. Dash and ellipsis rewriting stays off
for Chinese/Japanese (dash = two U+2014, ellipsis = two U+2026) (#8).

The ticket gives these exemplars but does not enumerate every language's pair;
the complete table is still to be written (see Not decided here).

## RTL posture

- Arabic/Hebrew as L1 display is in v1: `dir="auto"` feedback blocks with inline
  isolation of Latin runs (1–2 days) (#8).
- Arabic/Hebrew as writable target prose is out of v1 (8–12 dev-days:
  per-block direction, bidi caret/selection QA, empty-block inheritance, native
  review) (#8).
- Logical CSS properties and profile-derived `lang`/`dir` land with the LTR
  work, so the door stays open (#6, #8).

## Implementation implications

These are post-map changes; this task does not edit code (#1, #8):

- per-script stacks and metrics in `packages/app/src/renderer/src/styles.css`;
- full-subset Inter imports (400/500/600/400-italic) in `main.tsx`;
- dropping the hard-coded `<html lang="zh-CN">` and deriving `lang`/`dir` from
  the profile;
- `text-autospace`, `line-break`, and `text-align` rules on the prose root;
- the named chrome scale, scrim/focus-ring/small-label recipes, and the single
  global scrollbar treatment in the same stylesheet;
- page headings use `text-balance`; brand/identifier text (`Sema <version>` in
  Settings) carries `translate="no"` so chrome translation leaves identifiers
  intact; the onboarding wordmark is the outlined image with `Sema` alt text
  (#3, #12);
- keeping the existing Paper tokens and using no new colours.

The current `--prose-size: 19px` / `--prose-leading: 1.85` and the single
`--font` stack are pre-policy values. The table above supersedes them for prose;
UI chrome stays on Inter. This is an implementation task, not a new decision
(#8).

## Cross-surface use

- Studio prose, marks, and card text use the target script's stack/metrics; CJK
  is never faux-italicised (#7, #9).
- The suggested fix carries no italics in any script; weight 600 and ink alone
  (#7, #8, #9).
- Journal quotes are target prose; categories and explanations are L1 content
  and may be RTL as L1 display (#9).
- Drill sentences are target prose at the prose size; the one red target span
  does not change the stack (#10).
- The interface-language fallback (English copy for untranslated UI) is an i18n
  rule, not a typography rule (#3, #12).

## Not decided here

- The complete per-language quote/punctuation table. #8 gives the rule and the
  `「」` / `«»` / Simplified examples, but not every Latin target's pair.
- The full RTL UI layout (only L1 display blocks are in v1; target RTL is out).
- Font licensing/packaging details and the exact full-subset files.

## Coherence notes

- **Settled after assembly:** the suggested fix is weight 600, ink only, in
  every script; target units follow script class (space-delimited = words, CJK =
  `字`); the language catalog admits only these seven script rows (#3, #7, #8).
- **Pre-policy code:** the current `styles.css` single stack and 19/1.85 prose
  tokens, the Latin-only Inter import, and the hard-coded `<html lang="zh-CN">`
  are the state #6/#8 correct post-map. They are not evidence against the
  policy.
- **Consistency:** the script table is the single source for prose stacks;
  surface files should reference it rather than restating stack names.
- **Amendment (2026-11-28):** a named UI chrome scale
  (`--type-micro/label/caption/small-control/control/body/section`) replaces
  ad-hoc chrome sizes while preserving compact-button density, with
  shared scrim/focus-ring/small-label recipes, a visible focus ring on
  `.doc-editor .tiptap`, `text-balance` on page headings, and `translate="no"` on
  brand/identifier text. The global custom scrollbars and all
  reduced-motion behaviour remain; prose stacks and metrics are untouched.
