# Sema typography: per-script stacks, prose metrics, and the RTL decision

**Method.** Everything below is either an **observed fact** (cited) or an **inference** (marked). The repo evidence comes from `packages/app/src/renderer/src/styles.css`, `main.tsx`, `editor-pane.tsx`, and the installed `@fontsource/inter@5.3.0` package. macOS font presence was also checked directly on this machine (`system_profiler SPFontsDataType`, macOS 27.2.1). No files were written.

---

## 1. Bottom line

1. **The current stack is Latin-first and Simplified-Chinese-only.** `'PingFang SC', 'Microsoft YaHei'` forces Simplified glyph shapes onto Traditional Chinese prose, and names no Japanese, Korean, Arabic, Hebrew, or (explicitly) Cyrillic/Greek face. [styles.css:9-10]
2. **Chromium gives you total control over the first font that has the glyph, and almost none over what happens after that.** If the named stack misses a glyph, Blink uses hard-coded per-script lists on Windows and CoreText cascade lists on macOS. Those fallbacks are often wrong for prose: Blink's Cyrillic and Greek fallback is **Times New Roman**, and its Hebrew fallback is **David → Segoe UI**. [font_fallback_win.cc]
3. **Inter covers Greek and Cyrillic well enough for the likely target languages — but Sema does not currently ship those subsets.** `main.tsx` imports `latin-400/500/600` only. Because those per-subset files have no `unicode-range`, Inter is effectively a Latin-only face in the current build; Russian and Greek prose falls through to the system (on Windows, to a serif). This is a one-line-per-weight fix.
4. **The current 19px / 1.85 tokens are already comfortable for Latin and CJK**, but the right per-script numbers differ: CJK wants ~5% smaller and ~1.85 leading; Arabic wants the same size but ~1.95 leading; Hebrew ~1.85. Recommended: **Latin/Cyrillic/Greek 19/1.8, CJK 18/1.85, Arabic 19/1.95, Hebrew 19/1.85.**
5. **RTL as a _target_ language should be out of v1; RTL as an _L1 for feedback display_ should be in.** Editing RTL is 8–12 dev-days plus native review and an open-ended bidi-caret bug tail; displaying Arabic/Hebrew feedback is 1–2 days. Keep the code RTL-ready with logical CSS properties and `lang`/`dir` plumbing.

---

## 2. How Chromium actually picks a font

### 2.1 Matching is per character, not per run

Blink resolves `font-family` through `FontFallbackList`, then shapes with HarfBuzz. When shaping hits a character the listed fonts lack, `FontFallbackIterator` asks the platform for a surrogate font and continues, font by font, until the `.notdef` gaps are filled. So a single paragraph can legitimately be rendered by three or four faces. [Chromium fonts overview](https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/renderer/platform/fonts)

Consequences for Sema:

- Listing `Inter` first does **not** mean "everything is Inter"; it means "everything Inter has a glyph for is Inter".
- `font-family` order is respected exactly. There is no "closest family" heuristic across the named list.
- Line-box height comes from the fonts actually used on the line, which is why mixing scripts changes leading unless `line-height` is a unitless number (Sema already uses `1.85`, which is correct).

### 2.2 The fallback itself is platform code

The CSS Fonts spec calls this "installed font fallback" and explicitly leaves it UA-dependent. Blink's own documentation says the logic "varies by platforms". [LocaleInFonts.md](https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/renderer/platform/fonts/LocaleInFonts.md)

**Windows** uses a hard-coded script → font-family list in `font_fallback_win.cc`. The relevant entries (verified in source):

| Script          | Blink's fallback order on Windows                                                               |
| --------------- | ----------------------------------------------------------------------------------------------- |
| Simplified Han  | `Noto Sans SC` → `Noto Sans CJK SC` → **`Microsoft YaHei`** → `simsun`                          |
| Traditional Han | `Noto Sans TC` → `Noto Sans CJK TC` → **`Microsoft JhengHei`** → `pmingli`                      |
| Japanese        | `Noto Sans JP` → `Noto Sans CJK JP` → `Meiryo` → `Yu Gothic` → `MS PGothic` → `Microsoft YaHei` |
| Korean          | `Noto Sans KR` → `Noto Sans CJK KR` → `Malgun Gothic` → `Gulim`                                 |
| Cyrillic        | **`Times New Roman`**                                                                           |
| Greek           | **`Times New Roman`**                                                                           |
| Arabic          | **`Tahoma` → `Segoe UI`**                                                                       |
| Hebrew          | **`David` → `Segoe UI`**                                                                        |

Source: [font_fallback_win.cc](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/platform/fonts/win/font_fallback_win.cc)

Two things stand out. First, if Inter's Cyrillic/Greek subsets are missing, Russian or Greek text inside a sans-serif Chinese or English document renders in a **serif** face — a visible, embarrassing failure. Second, Windows' Hebrew fallback tries `David` first, but David ships in the optional "Hebrew Supplemental Fonts" package, so on a default install Hebrew actually lands on `Segoe UI`. [Windows 11 font list](https://learn.microsoft.com/en-us/typography/fonts/windows_11_font_list)

**macOS** does not use a table. Modern Chromium builds a CoreText cascade list for the _content language_ (`CTFontCopyDefaultCascadeListForLanguages`) and hands it to `CTFontCreateForString`; there is also special handling for Arabic (Nastaliq for Urdu). [font_cache_mac.mm](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/platform/fonts/mac/font_cache_mac.mm) The older Chromium doc's "Mac relies on Core Graphics to do the job" is still directionally true. [LocaleInFonts.md](https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/renderer/platform/fonts/LocaleInFonts.md)

### 2.3 `lang` is a real lever, especially for Han

For Unified Han, Blink resolves the regional variant using, in order: the node's language, the browser's Accept-Language list, the default language, and (Windows only) the system locale. `scriptForHan()` lets `en-JP` mean "Latin UI, Japanese glyphs". [LocaleInFonts.md](https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/renderer/platform/fonts/LocaleInFonts.md)

This matters twice for Sema:

- **It is not a substitute for naming the right font.** On macOS the cascade list is language-aware, but the exact result still depends on OS font availability. Naming `PingFang TC` is deterministic; relying on `lang="zh-Hant"` is not.
- **`lang` must move with the profile.** Sema hard-codes `<html lang="zh-CN">` and marks the sample prose `lang="en"`. [index.html:1, editor-pane.tsx:31] For a Russian or Traditional-Chinese profile, the prose element needs its own `lang` (`ru`, `zh-Hant`) regardless of UI language, or Han fallback and font selection will be wrong.

### 2.4 How much control a web app has

| Lever                          | Control                                                                                        |
| ------------------------------ | ---------------------------------------------------------------------------------------------- |
| `font-family` order            | Full, as long as the named family exists on the platform                                       |
| `@font-face` + `unicode-range` | Full, for bundled fonts                                                                        |
| `lang` / `xml:lang`            | Indirect: affects Han variant and macOS cascade lists                                          |
| OS fallback list               | None. No CSS property or API exposes it                                                        |
| Detect installed fonts         | Effectively none for silent selection; `queryLocalFonts()` is permission-gated and interactive |

The practical rule: **name every target script explicitly**. Never let a target script reach installed fallback, because the fallback was chosen for UI text, not for long-form prose.

---

## 3. Font inventory by platform and script

Quality column is my judgment (I), based on the face's design role and the vendor's description (F).

### macOS

| Script              | Faces present                                                                     | Quality pick                                                      |
| ------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Simplified Chinese  | **PingFang SC**, Hiragino Sans GB, Songti SC, Kaiti SC, Heiti SC, STHeiti         | **PingFang SC** for UI/prose; **Songti SC** if a serif is offered |
| Traditional Chinese | **PingFang TC**, PingFang HK, Songti TC, Kaiti TC                                 | **PingFang TC**; **Songti TC** for serif                          |
| Japanese            | **Hiragino Sans**, Hiragino Mincho ProN                                           | Hiragino Sans / Mincho                                            |
| Korean              | **Apple SD Gothic Neo**, AppleMyungjo                                             | Apple SD Gothic Neo                                               |
| Cyrillic            | Inter (if loaded), SF Pro, Helvetica Neue, Arial                                  | Inter                                                             |
| Greek               | Inter (if loaded), SF Pro, Helvetica Neue, Arial                                  | Inter                                                             |
| Arabic              | **Geeza Pro**, SF Arabic, Al Bayan, Damascus, Baghdad, Nadeem, Diwan Kufi, Farisi | Geeza Pro (guaranteed); SF Arabic (modern, if it resolves)        |
| Hebrew              | **Arial Hebrew**, SF Hebrew, Arial Hebrew Scholar                                 | Arial Hebrew (guaranteed); SF Hebrew if it resolves               |

Sources: Apple's system-font list [developer.apple.com/fonts/system-fonts](https://developer.apple.com/fonts/system-fonts/), Apple's SF Arabic/SF Hebrew descriptions [developer.apple.com/fonts](https://developer.apple.com/fonts/), and direct `system_profiler` output on this machine.

Observed on this macOS 27 machine: PingFang SC/TC/HK/MO, Songti SC/TC, Kaiti SC/TC, Hiragino Sans, Hiragino Sans GB, Hiragino Mincho ProN, Apple SD Gothic Neo, Geeza Pro, Arial Hebrew are all enumerated. `SFArabic.ttf` and `SFHebrew.ttf` exist in `/System/Library/Fonts`, but the families are **not enumerated** by `system_profiler` — so treat `'SF Arabic'` / `'SF Hebrew'` as optional first tries, with Geeza Pro / Arial Hebrew as the guaranteed names. (I)

No Yu Gothic on this machine, despite appearing in Apple's list. Don't rely on it on macOS.

### Windows 11

| Script              | Faces present (base install unless noted)                                                                                                                 | Quality pick                                      |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Simplified Chinese  | **Microsoft YaHei**, SimSun, (FOD: DengXian, SimHei, FangSong, KaiTi)                                                                                     | **Microsoft YaHei**; SimSun for serif             |
| Traditional Chinese | **Microsoft JhengHei**, MingLiU/PMingLiU, (FOD: DFKai-SB)                                                                                                 | **Microsoft JhengHei**; MingLiU for serif (dated) |
| Japanese            | **Yu Gothic**, MS Gothic, (FOD: Meiryo, Yu Mincho, BIZ UD)                                                                                                | Yu Gothic; Meiryo if installed                    |
| Korean              | **Malgun Gothic**, (FOD: Batang, Gulim, Dotum)                                                                                                            | Malgun Gothic                                     |
| Cyrillic            | **Segoe UI**, Arial, Times New Roman, Tahoma                                                                                                              | Inter (bundled)                                   |
| Greek               | **Segoe UI**, Arial, Times New Roman, Tahoma                                                                                                              | Inter (bundled)                                   |
| Arabic              | **Segoe UI**, Tahoma, Arial, Times New Roman; (FOD: Traditional Arabic, Simplified Arabic, Sakkal Majalla, Arabic Typesetting, Aldhabi, Urdu Typesetting) | Segoe UI; Tahoma fallback                         |
| Hebrew              | **Segoe UI**, Tahoma, Arial, Times New Roman; (FOD: David, Gisha, Levenim MT, Miriam, Narkisim, Rod, Aharoni)                                             | Segoe UI; David/Gisha fallback                    |

Sources: [Windows 11 font list](https://learn.microsoft.com/en-us/typography/fonts/windows_11_font_list), [Script and font support in Windows](https://learn.microsoft.com/en-us/globalization/fonts-layout/font-support). The script-support page confirms Segoe UI has Arabic and Hebrew since Windows 8, and that Arial/Tahoma/Times New Roman/Courier New also cover them.

**Quality note (I).** Microsoft YaHei and PingFang SC/TC are both modern, screen-oriented neo-grotesques designed for UI; they are good at 18–19px. Microsoft JhengHei is comparable for Traditional. SimSun/MingLiU are book faces whose screen hinting is poor at large sizes; use them only if a serif option is added. Segoe UI's Arabic and Hebrew are competent UI faces but not book faces; Geeza Pro is a proper Naskh but looks dated. If Arabic or Hebrew becomes a target language, bundle **Noto Naskh Arabic** / **Noto Sans Hebrew** rather than rely on system faces.

---

## 4. Inter: good enough for Cyrillic and Greek, but not as currently loaded

### 4.1 Coverage

Inter's own site claims 147 languages and lists Greek plus 13 Cyrillic languages (Russian, Ukrainian, Belarusian, Bulgarian, Serbian, Macedonian, Bosnian, Chechen, Ossetic, Sakha, Uzbek, Azerbaijani). [rsms.me/inter](https://rsms.me/inter/) Google Fonts' metadata shows `cyrillic`, `cyrillic-ext`, `greek`, `greek-ext`, `latin`, `latin-ext`, `vietnamese` subsets. [fonts.google.com/metadata/fonts/Inter](https://fonts.google.com/metadata/fonts/Inter)

**Inference:** Inter is a good choice for Russian, Ukrainian, Bulgarian, Serbian, Macedonian, Greek (including polytonic, since `greek-ext` covers U+1F00–1FFF). It is not a native Cyrillic text face — its Cyrillic is drawn to match Inter's Latin proportions — and it does not cover Central Asian Cyrillic (Kazakh, Kyrgyz) or Church Slavonic. If Sema later adds Kazakh, bundle Noto Sans.

### 4.2 The concrete bug in the current build

`main.tsx` imports only:

```ts
'@fontsource/inter/latin-400.css'
'@fontsource/inter/latin-500.css'
'@fontsource/inter/latin-600.css'
'@fontsource/inter/latin-400-italic.css'
```

The per-subset files declare `font-family: 'Inter'` with **no `unicode-range`** (verified in `node_modules/.pnpm/@fontsource+inter@5.3.0/.../latin-400.css`). The weight-level files (`400.css`) are the ones that contain all subsets with `unicode-range`. So in the current build Inter has no Cyrillic or Greek glyphs at all; the browser falls through to `-apple-system`/`Helvetica Neue`/`Arial`, and on Windows ultimately to Blink's **Times New Roman** fallback for those scripts. Russian prose would render in a serif inside a sans-serif document.

**Fix:** import `400.css`, `500.css`, `600.css`, `400-italic.css` instead of the `latin-*` files, or add `cyrillic-400.css` and `greek-400.css` alongside them. The browser only downloads the subsets actually used; the Cyrillic and Greek WOFF2 files are ~7.5 KB each. (`unicode-range` is what makes that lazy behavior work. [MDN @font-face unicode-range](https://developer.mozilla.org/en-US/docs/Web/CSS/@font-face/unicode-range))

### 4.3 Latin + Cyrillic + Greek stack

```css
--font-prose:
  'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif;
```

One family for all three scripts is the right call: it keeps x-height and weight consistent when a Russian sentence quotes an English term, and it avoids the "serif inside sans" failure. The alternative — a Cyrillic-native face like PT Serif/Sans — is only worth it if Russian becomes a primary market and prose quality is judged insufficient.

---

## 5. Prose metrics per script

### 5.1 The principle

Font size is not an optical quantity. A Latin lowercase letter occupies roughly its x-height (~0.52 em in Inter/SF), a capital its cap height (~0.70 em), and a Han character fills ~0.82 em of its square. At the same `px`, **Han looks ~17% taller than Latin caps and ~56% taller than Latin lowercase**; Arabic looks _smaller_ at the same px because its effective x-height is lower, but its ascenders, descenders and diacritics reach much further vertically. [Google Fonts: x-height and the em square](https://fonts.google.com/knowledge/choosing_type/exploring_x_height_the_em_square); [Typotheque: Typesetting CJK](https://www.typotheque.com/articles/typesetting-cjk-text); [ALREQ §7.4](https://www.w3.org/TR/alreq/)

Typotheque's guidance is explicit: at the same size, Latin next to CJK "tends to appear too small and often needs to be scaled up", and CJK leading of **around 1.7** improves readability. IBM's design language takes the other side of the same coin: for Chinese, Japanese, Korean, Thai, Devanagari and Arabic, **decrease the point size to 95%** while keeping the Latin line height. [IBM type scale](https://www.ibm.com/design/language/typography/type-scale/)

For line height, JLREQ recommends a line gap between half an em and one em — i.e. **line-height 1.5–2.0**, with the larger end for lines longer than 35 characters. [JLREQ](https://www.w3.org/TR/jlreq/) ALREQ says Arabic ascenders and descenders "extend much further than those of the Latin script", which is the reason Arabic needs more leading. [ALREQ §7.4](https://www.w3.org/TR/alreq/)

### 5.2 Recommended numbers vs the current tokens

Current: `--prose-size: 19px; --prose-leading: 1.85`. Content width is 680px − 2×44px = **592px**, i.e. ~62 Latin characters or ~33 Han characters per line at these sizes. Both are healthy measures.

| Script              | Size     | Line-height | Computed leading | Change vs 19/1.85          |
| ------------------- | -------- | ----------- | ---------------- | -------------------------- |
| Latin               | 19px     | **1.8**     | 34.2px           | −0.95px/line               |
| Cyrillic            | 19px     | **1.8**     | 34.2px           | −0.95px                    |
| Greek               | 19px     | **1.8**     | 34.2px           | −0.95px                    |
| Simplified Chinese  | **18px** | **1.85**    | 33.3px           | −1px size; +0.15px leading |
| Traditional Chinese | **18px** | **1.85**    | 33.3px           | same                       |
| Arabic              | 19px     | **1.95**    | 37.1px           | +1.9px leading             |
| Hebrew              | 19px     | **1.85**    | 35.2px           | unchanged                  |

Rationale per script:

- **Latin/Cyrillic/Greek.** 1.5–1.8 is the conventional band for long-form web prose; 1.85 is at the generous end. Dropping to 1.8 changes the line by less than 1px and keeps the Paper feel. If the Paper spacing is a hard design constraint, keeping 1.85 is defensible. (I)
- **CJK.** 18px is 95% of 19px, matching IBM's adjusted scale; it compensates for Han's larger optical size and gives ~33 characters per line. 1.85 sits inside JLREQ's 1.5–2.0 and near Typotheque's 1.7 recommendation, with extra room for the denser texture. (F + I)
- **Arabic.** Keep 19px — Arabic's smaller effective x-height argues against shrinking it — and raise leading to 1.95 to clear diacritics and deep descenders. Practitioner guidance converges on 1.6–1.8 for unvocalised body text and 1.9–2.1 for fully vocalised text; Sema's prose is normally unvocalised, so 1.95 is comfortable rather than excessive. [ALREQ](https://www.w3.org/TR/alreq/); [Postext Arabic layout](https://postext.dev/en/docs/arabic-layout) (I for the exact value)
- **Hebrew.** Treat as Latin for size; Hebrew's ascenders/descenders and niqqud benefit from 1.85. (I)
- **Minimums.** Don't go below 16px for Arabic naskh body text (dots and joins collapse), 16px for CJK (complex characters lose detail), or 15px for Latin. Sema's 18–19px is comfortably above all three.

### 5.3 What not to do

- Don't set `line-height: normal`. It resolves to each font's metrics, and PingFang (≈1.40), Inter (≈1.21) and Geeza Pro will disagree; a unitless value makes mixed-script lines agree. (F: normal is font-metric-derived; I: the specific ratios.)
- Don't apply `letter-spacing` to Arabic: it breaks the joins. CSS Text says a UA that cannot stretch a cursive script "must not apply spacing between any pair of that script's typographic letter units at all". [CSS Text 4](https://drafts.csswg.org/css-text-4/) (The spec quote is cited in [Recast's Arabic guide](https://recastux.com/guides/arabic-typefaces-numerals-saudi-uae-apps).)
- Don't use `text-rendering: optimizeLegibility` on CJK prose. It buys nothing for Han and can enable unwanted ligature/kerning work; keep it for UI chrome only. (I)

---

## 6. What mature multilingual writing apps ship

| App                     | Prose font stack                                                                                                                                                                      | Size / leading                              | Note                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Joplin**              | `Roboto` (global theme font); monospace editor                                                                                                                                        | 15px rendered note, `1.6em`                 | Latin-only stack; CJK relies on OS fallback. [theme.ts](https://github.com/laurent22/joplin/blob/dev/packages/lib/theme.ts)                                                                                                                                                                                                                                                                        |
| **Zettlr**              | `-apple-system, BlinkMacSystemFont, "Avenir Next", Avenir, "Helvetica Neue", Helvetica, Ubuntu, Roboto, Noto, "Segoe UI", Arial, sans-serif`; "Frankfurt" theme uses `Crimson, serif` | `1em` / `1.4`; default editor size **18px** | Latin-only; ships Crimson for serif. [editor.ts](https://github.com/Zettlr/Zettlr/blob/develop/source/common/modules/markdown-editor/theme/editor.ts), [berlin.ts](https://github.com/Zettlr/Zettlr/blob/develop/source/common/modules/markdown-editor/theme/themes/berlin.ts), [config](https://github.com/Zettlr/Zettlr/blob/develop/source/app/service-providers/config/get-config-template.ts) |
| **Mark Text** (v0.17.1) | `"Open Sans", "Clear Sans", "Helvetica Neue", Helvetica, Arial, sans-serif`                                                                                                           | **16px / 1.6**                              | Latin-only; bundled Open Sans. [default.css](https://github.com/marktext/marktext/blob/v0.17.1/src/muya/themes/default.css)                                                                                                                                                                                                                                                                        |
| **Logseq**              | `'Inter var'` + `var(--ls-font-family), sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, ...`                                                            | body `1.5`                                  | Explicitly sets `text-autospace: normal`; one of the few apps that opted into CJK/Latin auto-spacing. [common.css](https://github.com/logseq/logseq/blob/master/src/main/frontend/common.css)                                                                                                                                                                                                      |

**Takeaway (F + I).** All four ship a single Latin-first stack and let the OS handle CJK. That works, but it gives no SC/TC control, no per-script leading, and no guarantee of the same face on both platforms. Sema's per-profile target language makes an explicit per-locale stack both possible and worthwhile. Their numbers (15–18px, 1.4–1.6) are compact editor defaults; Sema's 19px is deliberately more readerly, which is appropriate for a writing app rather than a note-taking tool.

---

## 7. RTL: what it actually takes

### 7.1 `direction: rtl` is necessary, not sufficient

ProseMirror's maintainer says the right thing to do is leave direction to the browser: "browsers implement direction handling pretty well … just using CSS `direction` should just work." But he adds the caveat that none of the developers are intimately familiar with RTL writing, "so this hasn't been rigorously tested yet and you might run into quirks." [ProseMirror discuss #1318](https://discuss.prosemirror.net/t/does-prosemirror-support-rtl-languages-editing/1318)

That is the honest state of the art: the browser handles shaping, mirroring and most caret movement, but the edge cases are real and under-specified.

### 7.2 Paragraph direction is the hard part

HTML's `dir="auto"` uses the first strong character (UAX #9 P2/P3). The spec itself calls the heuristic "very crude" and says authors should use it "only as a last resort". Critically, the per-paragraph refinement applies only to `<textarea>` and `<pre>` — **not** to a `contenteditable` div. [HTML spec, the dir attribute](https://html.spec.whatwg.org/multipage/dom.html#the-dir-attribute)

So this is wrong:

```html
<div contenteditable="true" dir="auto">… whole document …</div>
```

It resolves one direction for the entire document from the first strong character. An Arabic paragraph after an English opening sentence will sit left-aligned forever. The correct model is **direction per block**: either a `dir` attribute on every paragraph/heading, or a CSS rule that computes it per block.

Two mechanisms are available:

| Mechanism                               | What it does                                                           | Cost                                                                            |
| --------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `dir="auto"` on each block node         | First-strong + bidi isolation, per block                               | Needs a schema attribute; TipTap's built-in `TextDirection` extension does this |
| `unicode-bidi: plaintext` on each block | Computes direction from content via UAX #9 P2/P3, per block, no markup | One CSS line; Chrome 48+                                                        |

`unicode-bidi: plaintext` is the cheaper experiment: it makes each paragraph's base direction follow its own first strong character without touching the document schema. [MDN unicode-bidi](https://developer.mozilla.org/en-US/docs/Web/CSS/unicode-bidi) The catch is alignment: `text-align: start` must resolve against the paragraph's computed direction, which needs verification in Electron 45/Chromium 156; and empty paragraphs have no strong character, so their direction falls back to the parent. A half-day spike would settle whether this approach is viable. (I — this is the single highest-leverage unknown in the RTL estimate.)

TipTap's built-in support (shipped November 2025) is worth knowing: `textDirection: 'auto'` adds a `dir` attribute to every node and supports `setTextDirection('ltr'|'rtl'|'auto')` per selection. [TipTap text direction example](https://tiptap.dev/docs/examples/basics/text-direction), [setTextDirection](https://tiptap.dev/docs/editor/api/commands/nodes-and-marks/set-text-direction) It does not solve empty-block inheritance or manual override persistence by itself, but it removes the schema work.

### 7.3 Caret and selection are browser-internal

This is the part no framework fixes. Chromium's own BiDi document explains why: logical and visual positions do not correspond one-to-one in bidirectional text, and there is **no standard** for how to map them. It shows the same logical string producing different visual caret positions in IE, Firefox and Chrome/WebKit, and notes that even arrow-key behavior is disputed (logical vs visual movement). [BiDi support in WebKit — Chromium](https://www.chromium.org/developers/rtl-in-webkit/)

Known failure modes to test:

- Enter at the end of an RTL paragraph: the new empty paragraph has no strong character, so `dir=auto` resolves it LTR and the caret jumps to the left until the first Arabic letter is typed.
- Home/End: visual extreme vs logical start — Chromium chooses one, and it may not match the user's expectation.
- Selection that crosses an LTR run inside RTL text: visual selection can look discontinuous.
- Pasting mixed content: the pasted block's direction may not match the surrounding paragraph.
- List markers and blockquote borders stay on the left unless CSS uses logical properties.
- Placeholder text in an empty RTL block aligns left.

The ProseMirror issue tracker has a representative example: an RTL navigation bug around marks was reported and closed, but the class of bug keeps recurring. [ProseMirror #1351](https://github.com/ProseMirror/prosemirror/issues/1351)

### 7.4 Inline isolation is a content-model issue

W3C's guidance: wrap an opposite-direction phrase in an element with `dir`, which both sets its base direction and **directionally isolates** it from the surrounding text. Without isolation, trailing punctuation "spills" to the wrong side — a comma after an English phrase inside an Arabic sentence can jump. [W3C: Inline markup and bidirectional text in HTML](https://www.w3.org/International/articles/inline-bidi-markup/)

For Sema this is not just CSS. If the document model stores plain text with marks, there is no element boundary around an English run, so there is nothing to isolate. Options: a render-time pass that wraps Latin runs in `<span dir="ltr">`, or accept minor punctuation quirks in mixed sentences. The former is 1–2 days and needs careful testing around marks (bold/italic/code) that straddle the boundary. (I)

### 7.5 Work breakdown and estimate

| Work item                                                                                                                                 | Dev-days          |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Profile → `lang`/`dir` plumbing; dynamic `<html lang>`; prose `lang`                                                                      | 0.5               |
| Logical CSS properties in the editor (blockquote border, list padding, indents, `text-align: start`)                                      | 0.5               |
| Per-block direction model: schema `dir` attribute, first-strong plugin, manual override, empty-block inheritance, serialization/migration | 2–3               |
| Bidi isolation for inline Latin runs, links, numbers                                                                                      | 1–2               |
| Editor affordances: list markers, blockquote, placeholder, selection, drag handles, bubble menus                                          | 1–2               |
| Arabic/Hebrew font stack and metrics                                                                                                      | 0.5               |
| QA matrix (Arabic + Hebrew, mixed LTR/RTL, IME, paste, undo, selection) and native-speaker review                                         | 3–4               |
| **Total**                                                                                                                                 | **8–12 dev-days** |

Plus: a 0.5–1 day spike on `unicode-bidi: plaintext` could remove 2–3 days if it holds up. Display-only RTL — Arabic/Hebrew feedback text in an otherwise LTR app — is **1–2 days**: `dir="auto"` on feedback blocks, a font that covers the script, and isolation on inline code/terms.

### 7.6 Recommendation for the in/out decision

**Out for v1 as a target language; in for v1 as an L1 display language.**

Reasons:

- The code cost is moderate, but the **QA and native-review cost is the real blocker**, and the bidi-caret bug tail is open-ended. Chromium's own documentation says there is no standard for the central mapping problem.
- Sema's feedback contract uses logical character offsets, so bidi does not threaten the journal or spans — the risk is concentrated in the editing surface, not the data model.
- The distinction matters commercially: an Arabic- or Hebrew-speaking learner writing English needs Arabic/Hebrew **feedback text** on day one, and that is cheap. An Arabic- or Hebrew-speaking learner writing Arabic/Hebrew prose is a different product bet.
- Keep the door open at near-zero cost: use logical properties now, derive `lang`/`dir` from the profile now, and put `unicode-bidi: plaintext` on prose blocks as an experiment behind a flag. None of that is wasted work.

If the decision is "in", budget two calendar weeks including a native reviewer, and ship the editor with per-block direction rather than a single root `dir`.

---

## 8. Quotes, punctuation, and mixed Chinese–Latin text

### 8.1 Smart quotes are an input feature, not CSS

CSS `quotes` only controls quotation marks generated for `<q>` and `content: open-quote`/`close-quote`; if set to `auto`, the marks are language-dependent. It does **not** curl straight quotes in user text. [MDN quotes](https://developer.mozilla.org/en-US/docs/Web/CSS/quotes)

So "smart quotes" in Sema is a TipTap input-rule concern. TipTap's Typography extension converts `...` → `…`, `--` → `—`, and straight quotes to curly quotes, all configurable (`openDoubleQuote`, `closeDoubleQuote`, `emDash`, `ellipsis`, …). [TipTap Typography](https://tiptap.dev/docs/editor/extensions/functionality/typography)

### 8.2 Per-script quote conventions

CLREQ specifies:

- **Taiwan / Traditional:** single corner brackets first — `「」`; double are `『』`.
- **Mainland / Simplified:** double curly quotes first — `“”`; single are `‘’`; corner brackets are used for vertical writing.
- **Book titles:** `《》` for books, `〈〉` for articles.

[CLREQ §5.2](https://www.w3.org/TR/clreq/)

This means a single global "smart quotes" toggle is wrong. TipTap's default `“ ”` is correct for Simplified horizontal prose, wrong for Traditional prose, and also wrong for French (`« »`), German (`„ “`), Russian (`« »`), and others. Either make quote style a profile-level choice driven by the target language, or leave quotes alone and let the IME/keyboard produce the right characters.

The same applies to dashes and ellipses. Chinese ellipsis is **six dots occupying two Han characters**, normally two consecutive `U+2026`; the em dash is two `U+2014`. A rule that turns `...` into a single `…` or `--` into a single `—` is wrong for Chinese. [CLREQ §5.4.1](https://www.w3.org/TR/clreq/)

**Policy:** enable Typography for Latin-script targets only, with a per-language quote table; disable the dash/ellipsis rules for Chinese and Japanese targets.

### 8.3 CSS for mixed Chinese–Latin text

| Property                            | Recommendation                                | Status                                                                             |
| ----------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------- |
| `text-autospace`                    | **Set `normal` explicitly** on the prose root | Chrome 140+; the shipping initial value is `no-autospace`, not the spec's `normal` |
| `text-spacing-trim`                 | Leave at default (`normal`)                   | Chrome 123+; initial value already trims CJK punctuation                           |
| `line-break`                        | `strict` for CJK blocks                       | Universal                                                                          |
| `text-align`                        | `start`, not `justify`                        | Universal                                                                          |
| `hanging-punctuation`               | **Don't plan on it**                          | Not implemented in Chromium; Safari 26.5+ only                                     |
| Manual spaces between Han and Latin | Don't insert; let `text-autospace` do it      | Chrome inserts ~1/8 em, within CLREQ's "no more than 1/4 em"                       |

Details:

- `text-autospace` is a real trap. MDN and the CSS spec say the initial value is `normal`, but Chromium's actual `default_value` is `no-autospace`; the Blink API owners required opt-in to match Safari's shipping behavior. [Chromium css_properties.json5](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/css/css_properties.json5); [MDN text-autospace](https://developer.mozilla.org/en-US/docs/Web/CSS/text-autospace); [BCD note](https://github.com/mdn/browser-compat-data/blob/main/css/properties/text-autospace.json)
- Chrome's implementation currently accepts only `normal` and `no-autospace`; the finer `ideograph-alpha`/`ideograph-numeric`/`insert`/`replace` values are not implemented. [Intent to Ship](https://groups.google.com/a/chromium.org/g/blink-dev/c/gwRvkPJ5pws)
- The inserted space is ~1/8 em and is skipped when an explicit space already exists. [Chrome i18n CSS blog](https://developer.chrome.com/blog/css-i18n-features); [measured test](https://neillin.com/en/blog/text-autospace/)
- CLREQ allows "up to 1/4 em" between Han and Latin/digits, and says no extra space is needed at line start/end or around Chinese punctuation. Chrome's 1/8 em is compliant. [CLREQ §6.3.3](https://www.w3.org/TR/clreq/)
- `text-spacing-trim` needs the font to have `halt` or `chws`; if it doesn't, the property is silently disabled. [MDN text-spacing-trim](https://developer.mozilla.org/en-US/docs/Web/CSS/text-spacing-trim)
- `hanging-punctuation` is defined but Chrome has never shipped it. [BCD](https://github.com/mdn/browser-compat-data/blob/main/css/properties/hanging-punctuation.json)
- `text-align: justify` for CJK is a print convention; at 33 characters per line on screen it produces loose lines and rivers. Ragged-right is the safer default. (I)

### 8.4 Emphasis and italics

Chinese has no italic tradition; synthetic oblique on Han is typographically poor. CLREQ documents **emphasis dots** (`●` or `•`, rendered via `text-emphasis`) as the Chinese way to emphasize. [CLREQ §5.3.1](https://www.w3.org/TR/clreq/) If Sema renders `<em>` inside Chinese prose, either map it to weight/color for `:lang(zh)` or use `text-emphasis: dot`. This is a small, high-polish win. (I)

---

## 9. Recommended policy and tokens

### 9.1 Tokens

```css
:root {
  /* Latin + Greek + Cyrillic */
  --font-prose:
    'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif;

  /* Simplified Chinese */
  --font-prose-hans:
    'Inter', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif;

  /* Traditional Chinese — never let an SC face into this stack */
  --font-prose-hant: 'Inter', 'PingFang TC', 'Microsoft JhengHei', 'Noto Sans TC', sans-serif;

  /* Arabic — only if RTL becomes a target */
  --font-prose-ar:
    'Inter', 'SF Arabic', 'Geeza Pro', 'Segoe UI', Tahoma, 'Noto Naskh Arabic', sans-serif;

  /* Hebrew — only if RTL becomes a target */
  --font-prose-he:
    'Inter', 'SF Hebrew', 'Arial Hebrew', 'Segoe UI', 'David', 'Noto Sans Hebrew', sans-serif;

  --prose-size: 19px;
  --prose-leading: 1.8;
}

.prose-doc {
  font-family: var(--font-prose);
  font-size: var(--prose-size);
  line-height: var(--prose-leading);
  text-align: start;
  text-autospace: normal;
  line-break: strict;
  text-wrap: pretty;
}

.prose-doc:lang(zh-Hans) {
  font-family: var(--font-prose-hans);
  font-size: 18px;
  line-height: 1.85;
}
.prose-doc:lang(zh-Hant) {
  font-family: var(--font-prose-hant);
  font-size: 18px;
  line-height: 1.85;
}
.prose-doc:lang(ar) {
  font-family: var(--font-prose-ar);
  line-height: 1.95;
}
.prose-doc:lang(he) {
  font-family: var(--font-prose-he);
  line-height: 1.85;
}
```

Notes:

- `:lang()` does hyphen-boundary prefix matching, so `:lang(zh-Hans)` matches `zh-Hans-CN`.
- Keep `Inter` first even in the Arabic/Hebrew stacks: Latin words and digits inside RTL prose then use Inter, and the RTL face only takes the Arabic/Hebrew glyphs.
- Don't put `Songti TC` in the sans stack just because macOS has it; it would make Traditional prose serif while Simplified is sans. Add a separate `--font-prose-serif-*` if a serif option ships.
- `text-autospace` is inherited, so the rule on `.prose-doc` covers the document; it has no effect outside Han + Latin/digit boundaries.

### 9.2 Rules

1. **Bundle Inter with full subsets.** Replace `latin-*` imports with `400.css`, `500.css`, `600.css`, `400-italic.css` (or add `cyrillic-*` and `greek-*`). Without this, Cyrillic and Greek are not Inter at all.
2. **One stack per target locale, not one global stack.** SC and TC must never share a stack; the current `'PingFang SC', 'Microsoft YaHei'` is a Traditional-Chinese bug.
3. **Never rely on installed fallback for a target script.** Name PingFang/YaHei for Han, Geeza/Segoe UI for Arabic, Arial Hebrew/Segoe UI for Hebrew. The OS fallback is chosen for UI text, not prose.
4. **Set `lang` on the prose element from the profile's target language**, and keep `<html lang>` for the UI language. Chromium uses the node language for Han variant selection and macOS cascade lists; a hard-coded `zh-CN` is wrong for every non-Chinese profile.
5. **Use unitless line-height and per-script values.** Latin/Cyrillic/Greek 1.8, CJK 1.85, Arabic 1.95, Hebrew 1.85; never `normal`.
6. **CJK 18px, everything else 19px.** This is the 95% adjustment IBM recommends and compensates for Han's larger optical size; the measure stays at ~33 Han chars per line.
7. **Opt into `text-autospace: normal`; leave `text-spacing-trim` alone; set `line-break: strict`; align `start`.** Don't insert manual spaces; don't use `hanging-punctuation`.
8. **No global smart quotes.** Make quote/dash/ellipsis conversion a per-language feature; disable it for Chinese and Japanese. For Latin targets, use the target language's quote pair, not TipTap's English defaults.
9. **RTL as target: out of v1. RTL as L1 display: in.** Use logical properties (`margin-inline-start`, `padding-inline`, `border-inline-start`, `text-align: start`) everywhere in the editor now; derive `dir` from the profile now; prototype `unicode-bidi: plaintext` before committing to schema-level direction.
10. **If a serif option is added later**, use Songti SC/TC on macOS and SimSun/MingLiU on Windows, or bundle Noto Serif SC/TC. Don't make it the default; PingFang/YaHei are better screen faces at 18–19px.

---

## 10. Facts vs inference

**Observed facts (cited):**

- Chromium matches `font-family` per character and then invokes platform fallback. [Chromium fonts](https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/renderer/platform/fonts)
- Windows fallback lists: Cyrillic/Greek → Times New Roman; Arabic → Tahoma → Segoe UI; Hebrew → David → Segoe UI; SC → Microsoft YaHei; TC → Microsoft JhengHei. [font_fallback_win.cc](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/platform/fonts/win/font_fallback_win.cc)
- macOS fallback is a CoreText cascade list built for the content language. [font_cache_mac.mm](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/platform/fonts/mac/font_cache_mac.mm)
- Han glyph selection uses the node language, then Accept-Language, then default, then system locale (Windows). [LocaleInFonts.md](https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/renderer/platform/fonts/LocaleInFonts.md)
- `text-autospace` ships in Chrome 140 with initial value `no-autospace`, contrary to the spec's `normal`. [css_properties.json5](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/css/css_properties.json5), [BCD](https://github.com/mdn/browser-compat-data/blob/main/css/properties/text-autospace.json)
- `text-spacing-trim` ships in Chrome 123; Firefox and Safari do not support it. [BCD](https://github.com/mdn/browser-compat-data/blob/main/css/properties/text-spacing-trim.json)
- `hanging-punctuation` is not implemented in Chromium. [BCD](https://github.com/mdn/browser-compat-data/blob/main/css/properties/hanging-punctuation.json)
- `unicode-bidi: plaintext` is Chrome 48+. [BCD](https://github.com/mdn/browser-compat-data/blob/main/css/properties/unicode-bidi.json)
- `dir=auto` uses first strong character; the spec calls the heuristic crude; per-paragraph behavior is only for `textarea`/`pre`. [HTML spec](https://html.spec.whatwg.org/multipage/dom.html#the-dir-attribute)
- Chromium's BiDi document states there is no standard for logical↔visual caret mapping and browsers differ. [chromium.org](https://www.chromium.org/developers/rtl-in-webkit/)
- ProseMirror's maintainer says CSS `direction` should work but RTL has not been rigorously tested. [discuss.prosemirror.net](https://discuss.prosemirror.net/t/does-prosemirror-support-rtl-languages-editing/1318)
- CLREQ quote conventions, ellipsis as two U+2026, 1/4 em max Han–Latin spacing, emphasis dots. [clreq](https://www.w3.org/TR/clreq/)
- JLREQ line gap 0.5–1 em, larger for lines over 35 characters. [jlreq](https://www.w3.org/TR/jlreq/)
- ALREQ: Arabic ascenders/descenders extend much further than Latin. [alreq](https://www.w3.org/TR/alreq/)
- Typotheque: CJK leading ~1.7; Latin looks too small next to CJK at the same size. [typotheque](https://www.typotheque.com/articles/typesetting-cjk-text)
- IBM: 95% adjusted scale for CJK and Arabic. [IBM](https://www.ibm.com/design/language/typography/type-scale/)
- Sema currently imports only Inter's Latin subsets. [main.tsx:2-5]
- Electron 45 bundles Chromium 156. [electron v45 DEPS](https://github.com/electron/electron/blob/v45.0.0/DEPS)

**Inference / judgment (mine):**

- The specific 18px CJK / 19px Arabic / 1.8 / 1.95 values are synthesized from the sources above; they are starting points, not published standards.
- Inter's Cyrillic is adequate for Russian/Ukrainian/Bulgarian/Serbian but not a native-quality Cyrillic text face; Central Asian Cyrillic is out of coverage.
- `unicode-bidi: plaintext` + `text-align: start` should give correct per-paragraph direction and alignment, but I have not run it in Electron 45; verify with a spike, especially the empty-paragraph and selection behavior.
- `'SF Arabic'` and `'SF Hebrew'` may not resolve by CSS family name on macOS; they are listed as optional first tries with guaranteed fallbacks behind them.
- Windows Segoe UI Arabic/Hebrew is competent but not a book face; bundling Noto Naskh Arabic / Noto Sans Hebrew is the quality move if RTL ships.
- The 8–12 dev-day RTL estimate is my planning estimate, not measured; the largest risk is bidi caret QA, not implementation.
- Synthetic oblique on Han is poor practice and should be replaced with weight/color or `text-emphasis`.

---

## 11. Primary sources

- Chromium fonts: https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/renderer/platform/fonts
- Chromium locale/font behavior: https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/renderer/platform/fonts/LocaleInFonts.md
- Chromium Windows fallback: https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/platform/fonts/win/font_fallback_win.cc
- Chromium macOS fallback: https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/platform/fonts/mac/font_cache_mac.mm
- Chromium BiDi editing: https://www.chromium.org/developers/rtl-in-webkit/
- CSS Fonts 4: https://drafts.csswg.org/css-fonts-4/
- CSS Text 4: https://drafts.csswg.org/css-text-4/
- HTML `dir`: https://html.spec.whatwg.org/multipage/dom.html#the-dir-attribute
- CLREQ: https://www.w3.org/TR/clreq/
- JLREQ: https://www.w3.org/TR/jlreq/
- ALREQ: https://www.w3.org/TR/alreq/
- Apple system fonts: https://developer.apple.com/fonts/system-fonts/
- Apple SF Arabic / SF Hebrew: https://developer.apple.com/fonts/
- Windows 11 font list: https://learn.microsoft.com/en-us/typography/fonts/windows_11_font_list
- Windows script/font support: https://learn.microsoft.com/en-us/globalization/fonts-layout/font-support
- Inter: https://rsms.me/inter/
- Google Fonts Inter metadata: https://fonts.google.com/metadata/fonts/Inter
- Typotheque CJK: https://www.typotheque.com/articles/typesetting-cjk-text
- IBM type scale: https://www.ibm.com/design/language/typography/type-scale/
- MDN `text-autospace`: https://developer.mozilla.org/en-US/docs/Web/CSS/text-autospace
- MDN `text-spacing-trim`: https://developer.mozilla.org/en-US/docs/Web/CSS/text-spacing-trim
- MDN `quotes`: https://developer.mozilla.org/en-US/docs/Web/CSS/quotes
- MDN `unicode-bidi`: https://developer.mozilla.org/en-US/docs/Web/CSS/unicode-bidi
- MDN `@font-face unicode-range`: https://developer.mozilla.org/en-US/docs/Web/CSS/@font-face/unicode-range
- MDN BCD: https://github.com/mdn/browser-compat-data
- W3C inline bidi markup: https://www.w3.org/International/articles/inline-bidi-markup/
- ProseMirror RTL: https://discuss.prosemirror.net/t/does-prosemirror-support-rtl-languages-editing/1318
- TipTap text direction: https://tiptap.dev/docs/examples/basics/text-direction
- TipTap Typography: https://tiptap.dev/docs/editor/extensions/functionality/typography
- Joplin theme: https://github.com/laurent22/joplin/blob/dev/packages/lib/theme.ts
- Zettlr theme: https://github.com/Zettlr/Zettlr/blob/develop/source/common/modules/markdown-editor/theme/editor.ts
- Mark Text theme: https://github.com/marktext/marktext/blob/v0.17.1/src/muya/themes/default.css
- Logseq CSS: https://github.com/logseq/logseq/blob/master/src/main/frontend/common.css
- Electron 45 DEPS: https://github.com/electron/electron/blob/v45.0.0/DEPS
