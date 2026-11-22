# How open-source writing apps handle design

**Research note for Sema · 2026-11-19 · branch `prototype/ui-round-1`**

_Paths under `prototype/` refer to tag `prototype-final`; the folder was removed from `main` after implementation._

Scope: the five most popular open-source apps whose core job is writing prose, markdown, journals, novels, or academic text. Evidence is limited to official repositories (source, README, in-repo docs) and official sites. No listicles, no closed-source apps, no general-purpose code editors.

Design citations are pinned to the commit I read; the star-table links point to the live repositories. Star counts were pulled from the GitHub/GitLab REST API on 2026-11-19 (UTC+8). Figures move; treat them as a snapshot.

**Bottom line, in five points**

1. Default writing surfaces are **neutral white or neutral charcoal**, with softened ink (never pure black) and **one cool accent** (green or blue). Ghost is the exception: monochrome chrome, serif prose.
2. **UI is always sans; prose is usually sans too.** Ghost is the only app that defaults prose to serif. Sizes cluster at **15–20px with 1.4–1.6 leading**; fixed measures at **740–960px**, with Joplin and Zettlr fluid.
3. **Reducing chrome is standard**, but always while keeping orientation: Mark Text dims non-active blocks, Zettlr mutes non-active lines, Ghost fades chrome automatically, Logseq has document mode. Joplin has no focus mode.
4. **Theming is token infrastructure**: semantic variables, light/dark pairs, system-follow plus explicit override, and often a custom-CSS escape hatch.
5. **The white space is warm paper, warm/colored dark grounds beyond Solarized teal, and two-ink restraint.** No default theme uses a warm dark, a red brand accent, or a black+red-only palette. Sema's planned themes sit mostly in that white space.

---

## 1. How the five were chosen

**Metric:** GitHub stars on the official repository, then a relevance screen: the product's primary artifact must be a text document a person writes. Notes and daily journals count; a CMS framework does not. Stars are a proxy for popularity, not usage or quality. This admits note-taking and publishing tools that are commonly used for long-form writing (Joplin, Logseq, Ghost), and it excludes code editors, closed-source apps, and CMS frameworks.

| Candidate      | Official repo                                                         |        Stars | Writing category               | Verdict      |
| -------------- | --------------------------------------------------------------------- | -----------: | ------------------------------ | ------------ |
| Mark Text      | [marktext/marktext](https://github.com/marktext/marktext)             |       64,147 | Markdown prose editor          | **Selected** |
| Joplin         | [laurent22/joplin](https://github.com/laurent22/joplin)               |       57,233 | Markdown notes / journal       | **Selected** |
| Ghost          | [TryGhost/Ghost](https://github.com/TryGhost/Ghost)                   |       55,853 | Publishing / long-form prose   | **Selected** |
| Logseq         | [logseq/logseq](https://github.com/logseq/logseq)                     |       45,651 | Outliner / daily journal / PKM | **Selected** |
| Zettlr         | [Zettlr/Zettlr](https://github.com/Zettlr/Zettlr)                     |       13,934 | Academic / markdown writing    | **Selected** |
| HedgeDoc       | [hedgedoc/hedgedoc](https://github.com/hedgedoc/hedgedoc)             |        7,516 | Collaborative markdown         | Not selected |
| Standard Notes | [standardnotes/app](https://github.com/standardnotes/app)             |        6,726 | Encrypted notes                | Not selected |
| WriteFreely    | [writefreely/writefreely](https://github.com/writefreely/writefreely) |        5,293 | Federated blogging             | Not selected |
| novelWriter    | [saga-soft/novelWriter](https://github.com/saga-soft/novelWriter)     |        3,240 | Novel writing                  | Not selected |
| Manuskript     | [olivierkes/manuskript](https://github.com/olivierkes/manuskript)     |        2,483 | Novel planning / writing       | Not selected |
| FocusWriter    | [gottcode/focuswriter](https://github.com/gottcode/focuswriter)       |          723 | Distraction-free prose         | Not selected |
| Apostrophe     | [GNOME GitLab](https://gitlab.gnome.org/World/apostrophe)             | 113 (GitLab) | Distraction-free prose         | Not selected |

Selection notes:

- **Ghost is a publishing platform, not a desktop editor.** It passes because its admin is a full-screen writing surface and its editor (Koenig) is the product's center. Its inclusion is flagged, not hidden.
- **Joplin and Logseq are notes-first.** They are the highest-star OSS tools that people actually draft prose in, and their editors are mature. The strict "prose-first only" list would drop them for much smaller apps, which would make the sample less representative of daily writing.
- **Apostrophe here is the GNOME writing app**, not `apostrophecms/apostrophe` (a CMS framework, 4,670 stars). The GNOME app lives on GitLab, where star counts are not comparable to GitHub's; it is listed for completeness.
- **Notable omissions:** Obsidian, Typora, Bear, Ulysses, iA Writer (closed source); VS Code, Neovim, Emacs (general-purpose editors); Anytype, AppFlowy, AFFiNE, Outline (workspace/wiki, not a writing document first).

Commit snapshots: Mark Text `e4ed4cf`, Joplin `575cb74`, Ghost `62de01b`, Logseq `8ab397f`, Zettlr `2ef0ba2`.

---

## 2. Design at a glance

|                             | Mark Text                           | Joplin                                      | Ghost                                                     | Logseq                                  | Zettlr                            |
| --------------------------- | ----------------------------------- | ------------------------------------------- | --------------------------------------------------------- | --------------------------------------- | --------------------------------- |
| License                     | MIT                                 | AGPL-3.0-or-later                           | MIT                                                       | AGPL-3.0                                | GPL-3.0                           |
| Surface                     | Electron desktop                    | Electron desktop                            | Web admin                                                 | Electron desktop                        | Electron desktop                  |
| UI font                     | Open Sans                           | Roboto                                      | Inter                                                     | Inter                                   | system UI                         |
| Prose default               | Open Sans 16px                      | Avenir/Arial 15px                           | Georgia 20px                                              | Inter 16px                              | System sans 16px                  |
| Prose leading               | 1.6                                 | ~1.6                                        | 1.6                                                       | 1.5                                     | 1.4                               |
| Measure                     | 800px (750px source)                | fluid; 600px recommended                    | 740px                                                     | 960px (1,440px wide)                    | fluid; 50px / 5–30vw margins      |
| Light ground / ink / accent | `#FFFFFF` / `#4D4D4D` / `#21B56F`   | `#FFFFFF` / `#32373F` / `#155BDA`           | `#FFFFFF` / `#0D0D0E` / none (black primary)              | `#FFFFFF` / `#433F38` / `#106BA3`       | `#FFFFFF` / `#50505A` / `#1CB27E` |
| Dark ground / ink / accent  | `#282828` / 70% white / `#409EFF`   | `#1D2024` / `#DDDDDD` / `#A6A6FF`           | `oklch(17.8% .002 255)` ≈ `#111112` / gray-200 / gray-200 | `#002B36` / `#A4B5B6` / `#8ABBBB`       | `#2B2B2C` / `#F0F0F0` / `#1CB27E` |
| Theme model                 | 32 alternate CSS files + custom CSS | 8 JS theme objects, 4 semantic token groups | one light/dark token pair, per-user                       | `data-theme` × 16 `data-color` palettes | 5 editor themes, each light/dark  |
| Focus tools                 | focus + typewriter + source         | none found                                  | auto-fading chrome                                        | document + wide mode                    | distraction-free + typewriter     |

Two things stand out immediately:

1. **UI is always sans.** None of the five sets its chrome in a serif. Serif is reserved for prose (Ghost) or for alternate editor themes (Zettlr Frankfurt).
2. **The prose canvas is neutral, not tinted.** All five default light grounds are pure white; the only warm grounds are Zettlr alternates (`#fffff8` / beige). Warm paper and colored dark grounds are outlier territory.

---

## 3. Mark Text

Snapshot: 64,147 stars · MIT · `e4ed4cf` · [marktext.me](https://marktext.me) · v0.24.0-dev

### Visual language

| Role             | Light (default)         | Dark                    |
| ---------------- | ----------------------- | ----------------------- |
| Ground           | `#FFFFFF`               | `#282828`               |
| Ink              | `#4D4D4D`               | `rgba(255,255,255,0.7)` |
| Strong ink       | `#333333`               | 80% white               |
| Accent           | `#21B56F` (green)       | `#409EFF` (blue)        |
| Chrome / sidebar | `rgba(242,242,242,0.9)` | `#232323`               |
| Selection        | `rgba(0,0,0,0.1)`       | `rgba(102,177,255,0.3)` |
| Error            | `#FF6969`               | accent (`#409EFF`)      |

Sources: [default light tokens](https://github.com/marktext/marktext/blob/e4ed4cf/packages/desktop/src/renderer/src/assets/styles/index.css#L17-L27), [sidebar tokens](https://github.com/marktext/marktext/blob/e4ed4cf/packages/desktop/src/renderer/src/assets/styles/index.css#L78-L83), [dark theme](https://github.com/marktext/marktext/blob/e4ed4cf/packages/desktop/src/renderer/src/assets/themes/dark.theme.css#L1-L28).

The light accent is a saturated mint green used for links, blockquote rules, cursor, and primary buttons. The dark theme switches to a blue accent rather than lightening the green — a different hue, not just a different value.

### Light/dark and theming

- Theme is a string preference, default `'light'`, with `followSystemTheme: true` and separate `lightModeTheme` / `darkModeTheme` choices: [preferences.ts](https://github.com/marktext/marktext/blob/e4ed4cf/packages/desktop/src/renderer/src/store/preferences.ts#L220-L224).
- Themes are complete CSS-variable bundles swapped at runtime; `themeColor.ts` imports each file and concatenates its Prism code theme: [themeColor.ts](https://github.com/marktext/marktext/blob/e4ed4cf/packages/desktop/src/renderer/src/util/themeColor.ts#L1-L20).
- There are **32 alternate `.theme.css` files** plus the default light token set: [themes directory](https://github.com/marktext/marktext/tree/e4ed4cf/packages/desktop/src/renderer/src/assets/themes).
- A free-form `customCss` preference is injected into a `<style id="custom-styles">` element: [preferences.ts](https://github.com/marktext/marktext/blob/e4ed4cf/packages/desktop/src/renderer/src/store/preferences.ts#L224), [theme.ts](https://github.com/marktext/marktext/blob/e4ed4cf/packages/desktop/src/renderer/src/util/theme.ts#L250-L264).

### Typography

| Role          | Value                                                     |
| ------------- | --------------------------------------------------------- |
| UI            | Open Sans, 16px base                                      |
| Prose         | Open Sans, 16px                                           |
| Leading       | 1.6                                                       |
| Measure       | 800px (`.mu-container` default); 750px source-mode column |
| Code          | DejaVu Sans Mono, 14px                                    |
| User controls | family, size, line height, max width                      |

Sources: [editor defaults](https://github.com/marktext/marktext/blob/e4ed4cf/packages/muya/src/assets/styles/blockSyntax.css#L1-L6), [column](https://github.com/marktext/marktext/blob/e4ed4cf/packages/muya/src/assets/styles/blockSyntax.css#L18-L25), [UI base](https://github.com/marktext/marktext/blob/e4ed4cf/packages/desktop/src/renderer/src/assets/styles/index.css#L226-L233), [preference defaults](https://github.com/marktext/marktext/blob/e4ed4cf/packages/desktop/src/renderer/src/store/preferences.ts#L165-L169).

The editor column has asymmetric padding — 74px left for block handles, 50px right — so the text is centered but the gutter is reserved for controls. This is a writing-editor detail worth stealing: controls live in the margin, not over the text.

### Layout chrome

- Custom 32px title bar (`--titleBarHeight`), a tab strip, a resizable sidebar (files, search, outline), and a centered editor: [index.css](https://github.com/marktext/marktext/blob/e4ed4cf/packages/desktop/src/renderer/src/assets/styles/index.css#L1-L3).
- Modes: Source Code, Typewriter, Focus — stated in the README: [README](https://github.com/marktext/marktext/blob/e4ed4cf/README.md#L138-L139).

### Distinctive decisions

1. **Focus mode dims every top-level block to 25% except the block holding the caret**, with a 200ms transition: [blockSyntax.css](https://github.com/marktext/marktext/blob/e4ed4cf/packages/muya/src/assets/styles/blockSyntax.css#L603-L621). It dims syntax and context, never the active sentence.
2. **Typewriter mode pads the editor by `50vh` top and bottom**, so the caret can sit at the optical center of the window instead of drifting to the bottom: [editor.vue](https://github.com/marktext/marktext/blob/e4ed4cf/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L2182-L2185).

---

## 4. Joplin

Snapshot: 57,233 stars · AGPL-3.0-or-later · `575cb74` · [joplinapp.org](https://joplinapp.org)

### Visual language

| Role             | Light                         | Dark                           |
| ---------------- | ----------------------------- | ------------------------------ |
| Ground           | `#FFFFFF`                     | `#1D2024`                      |
| Ink              | `#32373F`                     | `#DDDDDD`                      |
| Links            | `#155BDA`                     | `rgb(166,166,255)` / `#A6A6FF` |
| Sidebar          | `#313640` with white text     | `#181A1D` with white text      |
| Config surface   | `#F4F5F6`                     | `#2E3138`                      |
| Secondary button | white / `#2D5BE5`             | `#1D2024` / `#789FE9`          |
| Error            | `red` / `#D00707` destructive | `#FF4444`                      |
| Selection        | `#0096FF`                     | `#00AEFF`                      |

Sources: [light.ts](https://github.com/laurent22/joplin/blob/575cb74/packages/lib/themes/light.ts#L7-L45), [dark.ts](https://github.com/laurent22/joplin/blob/575cb74/packages/lib/themes/dark.ts#L10-L28).

The defining move is structural: a Joplin theme is not a palette but **four semantic color schemes** — (1) note content, (2) sidebar, (3) config screens, (4) secondary buttons — plus paired CodeMirror/Prism themes. The comments in `light.ts` spell this out, and each theme also names its CodeMirror/Prism pair: [light.ts](https://github.com/laurent22/joplin/blob/575cb74/packages/lib/themes/light.ts#L7-L63).

### Light/dark and theming

- Eight built-in themes: Light, Dark, Dracula, Solarized Light/Dark, Nord, Aritim Dark, OLED Dark: [themes directory](https://github.com/laurent22/joplin/tree/575cb74/packages/lib/themes).
- Auto system detection is the default, with a **preferred light theme** and **preferred dark theme** chosen independently: [builtInMetadata.ts](https://github.com/laurent22/joplin/blob/575cb74/packages/lib/models/settings/builtInMetadata.ts#L1039-L1095).
- Escape hatches: `userstyle.css` for rendered markdown and `userchrome.css` for the whole UI, both explicitly unsupported and unstable: [custom_css.md](https://github.com/laurent22/joplin/blob/575cb74/readme/apps/custom_css.md#L1-L7).

### Typography

| Role    | Value                                                   |
| ------- | ------------------------------------------------------- |
| UI      | Roboto (12px base, 26px toolbar)                        |
| Prose   | Avenir Next → Avenir → Arial, proportional; user family |
| Size    | 15px default                                            |
| Leading | `1.6em`                                                 |
| Measure | `0` = fill pane; docs recommend 600px                   |
| Code    | monospace                                               |

Sources: [global UI style](https://github.com/laurent22/joplin/blob/575cb74/packages/lib/theme.ts#L36-L50), [editor size](https://github.com/laurent22/joplin/blob/575cb74/packages/lib/models/settings/builtInMetadata.ts#L1669-L1681), [font fallback](https://github.com/laurent22/joplin/blob/575cb74/packages/app-desktop/gui/StyleSheets/StyleSheetContainer.tsx#L29-L35), [max width](https://github.com/laurent22/joplin/blob/575cb74/packages/lib/models/settings/builtInMetadata.ts#L1764).

Joplin's editor is proportional by default, not monospace. The fallback is Avenir Next/Arial; only code spans switch to mono. For a notes app this is a deliberate reading-first choice, even though the result is denser and less "book-like" than Ghost.

### Layout chrome

Default layout is a three-pane resizable arrangement: sidebar 250px, note list 250px, editor flexible: [MainScreen.tsx](https://github.com/laurent22/joplin/blob/575cb74/packages/app-desktop/gui/MainScreen.tsx#L86-L93). Panes can be rearranged and resized; plugins can add panels. Chrome is compact (12px UI, 26px toolbar), which suits a database of notes but is too dense for a teaching surface.

I found **no distraction-free, focus, or typewriter mode** in the desktop source. A search for `typewriter`, `distraction`, and `focus mode` in `packages/app-desktop` returned only a font-name string ("computer modern mono/typewriter"): [FontSearch.tsx](https://github.com/laurent22/joplin/blob/575cb74/packages/app-desktop/gui/ConfigScreen/controls/FontSearch.tsx#L83). Plugins could add one; the core does not ship it.

### Distinctive decisions

1. **A theme is a complete semantic contract**, not a color swap. Content, sidebar, settings, buttons, and code highlighting each get their own group, so a theme cannot accidentally leave one surface unreadable.
2. **System-follow with a preferred light/dark pair.** Most apps offer "auto"; Joplin lets the user pick which light theme and which dark theme auto resolves to.

---

## 5. Ghost

Snapshot: 55,853 stars · MIT · `62de01b` · [ghost.org](https://ghost.org)

Ghost is a web admin, so "window chrome" means browser chrome plus the admin layout, not an Electron frame. The writing surface is Koenig, Ghost's lexical editor.

### Visual language

| Role           | Light                              | Dark                                 |
| -------------- | ---------------------------------- | ------------------------------------ |
| Ground         | `#FFFFFF`                          | `oklch(17.8% 0.002 255)` ≈ `#111112` |
| Ink            | `oklch(16% 0.002 255)` ≈ `#0D0D0E` | gray-200 (≈ `#EFEFEF`)               |
| Primary action | near-black                         | gray-200                             |
| Accent         | gray-100 (neutral)                 | gray-900 (neutral)                   |
| Destructive    | red-600                            | red-500                              |
| Borders        | gray-200                           | translucent gray-900                 |

Sources: [light semantic tokens](https://github.com/TryGhost/Ghost/blob/62de01b/apps/shade/theme-variables.css#L4-L46), [dark semantic tokens](https://github.com/TryGhost/Ghost/blob/62de01b/apps/shade/theme-variables.css#L421-L440), [palette definition](https://github.com/TryGhost/Ghost/blob/62de01b/apps/shade/tailwind.theme.css#L24-L44).

Ghost's admin has **no chromatic brand accent**. Primary buttons are near-black, the accent token is a gray, and the only saturated colors are semantic (destructive red, chart/state colors). Editorial color comes from the site's own theme and content, not from the writing chrome. This is the most restrained palette in the sample.

### Light/dark and theming

- Per-user preference `nightShift: 'light' | 'dark' | 'system'`, stored in the user's accessibility preferences; new users get `system`: [user-preferences.ts](https://github.com/TryGhost/Ghost/blob/62de01b/apps/admin/src/hooks/user-preferences.ts#L80-L86).
- The resolved theme toggles `html.dark` and swaps Shade's semantic variables: [index.css](https://github.com/TryGhost/Ghost/blob/62de01b/apps/admin/src/index.css#L30-L36), [use-theme.ts](https://github.com/TryGhost/Ghost/blob/62de01b/apps/admin/src/hooks/use-theme.ts#L1-L60).
- There is no admin theme marketplace. Ghost's public theme system applies to published sites; the admin is one light/dark pair.

### Typography

| Role                | Value                                   |
| ------------------- | --------------------------------------- |
| UI                  | Inter (bundled variable font)           |
| Prose default       | Georgia / Times, serif, 20px            |
| Prose leading       | 1.6                                     |
| Title               | 48px, 1.18, 700                         |
| Measure             | 740px                                   |
| Editor font options | serif (default), sans, mono — per user  |
| Sans option         | Inter at 0.925 scale, 1.65 leading      |
| Mono option         | system mono at 0.85 scale, 1.75 leading |

Sources: [UI stack](https://github.com/TryGhost/Ghost/blob/62de01b/apps/shade/tailwind.theme.css#L127-L136), [bundled Inter](https://github.com/TryGhost/Ghost/blob/62de01b/apps/admin/src/assets/fonts/inter-admin/fonts.css#L1-L20), [body typography](https://github.com/TryGhost/Ghost/blob/62de01b/koenig/koenig-lexical/src/styles/components/kg-prose.css#L305-L318), [title](https://github.com/TryGhost/Ghost/blob/62de01b/apps/admin/src/editor/post-editor.tsx#L504-L508), [measure](https://github.com/TryGhost/Ghost/blob/62de01b/apps/admin/src/index.css#L291-L295), [font scaling](https://github.com/TryGhost/Ghost/blob/62de01b/apps/admin/src/index.css#L251-L289).

This is the only app in the sample whose **default prose is serif while the UI and headings are sans**. It reads like a magazine editor, not a note database. The font option is also the most disciplined: each choice adjusts size, leading, tracking, and inline-code metrics, not just `font-family`.

### Layout chrome

- Left admin navigation, a full-width editor, a header that holds status/publish actions, and a **350px right settings panel** that slides in: [editor-screen.tsx](https://github.com/TryGhost/Ghost/blob/62de01b/apps/admin/src/editor/editor-screen.tsx#L462-L466).
- The document column is 740px; wide/full cards break out of it, and the breakout math accounts for the settings panel.
- **Writing focus:** while the writer types, the header's status/actions, settings toggle, word count, and empty feature-image bar fade away; 10px of pointer travel brings them back. The back link stays visible: [writing-focus.ts](https://github.com/TryGhost/Ghost/blob/62de01b/apps/admin/src/editor/writing-focus.ts#L1-L12).

### Distinctive decisions

1. **The editor font is a reader preference that never affects the published post.** It is stored per user and mapped to `--kg-font-*` variables: [editor-font.ts](https://github.com/TryGhost/Ghost/blob/62de01b/apps/admin/src/editor/editor-font.ts#L1-L20), [user-preferences.ts](https://github.com/TryGhost/Ghost/blob/62de01b/apps/admin/src/hooks/user-preferences.ts#L73-L78), [index.css](https://github.com/TryGhost/Ghost/blob/62de01b/apps/admin/src/index.css#L251-L289).
2. **Distraction-free is automatic, not a mode.** Chrome fades on the first writing input and returns on intentional pointer movement. There is no "zen mode" toggle to manage.

---

## 6. Logseq

Snapshot: 45,651 stars · AGPL-3.0 · `8ab397f` · [logseq.com](https://logseq.com)

### Visual language

| Role             | Light     | Dark      |
| ---------------- | --------- | --------- |
| Ground           | `#FFFFFF` | `#002B36` |
| Secondary ground | `#F7F7F7` | `#023643` |
| Ink              | `#433F38` | `#A4B5B6` |
| Title ink        | `#0F1419` | `#93A1A1` |
| Links            | `#106BA3` | `#8ABBBB` |
| Active           | `#0069B6` | `#8EC2C2` |
| Border           | `#CCCCCC` | `#0E5263` |
| Selection        | `#E4F2FF` | `#338FFF` |

Sources: [light palette](https://github.com/logseq/logseq/blob/8ab397f/src/main/frontend/shui/vars-classic.css#L42-L68), [dark palette](https://github.com/logseq/logseq/blob/8ab397f/src/main/frontend/shui/vars-classic.css#L100-L120).

Logseq's default dark theme is **Solarized-derived teal**, not neutral charcoal. It is the only colored dark ground among the five defaults. The light theme is warm-gray ink on pure white, with a stronger blue for links and active states.

### Light/dark and theming

- `data-theme` supports `light`, `dark`, and `system`: [settings.cljs](https://github.com/logseq/logseq/blob/8ab397f/src/main/frontend/components/settings.cljs#L365-L381).
- `data-color` adds **16 accent palettes** (logseq, blue, brown, crimson, cyan, grass, green, indigo, orange, pink, plum, purple, red, teal, tomato, violet): [colors.css](https://github.com/logseq/logseq/blob/8ab397f/src/main/frontend/shui/colors.css).
- Tokens are namespaced `--ls-*` with Radix `--rx-*` primitives underneath, so a theme can change hue family without rewriting component CSS.

### Typography

| Role               | Value                          |
| ------------------ | ------------------------------ |
| UI / default prose | Inter / Inter var              |
| Serif option       | Lyon-Text → Georgia            |
| Mono option        | iA Writer Mono → Nitti → Menlo |
| Page text          | `1em` (16px)                   |
| Page title         | 36px                           |
| Leading            | 1.5                            |
| Measure            | 960px; 1,440px in wide mode    |
| Left sidebar       | 246px                          |

Sources: [type and measure tokens](https://github.com/logseq/logseq/blob/8ab397f/src/main/frontend/shui/vars-classic.css#L1-L15), [font stacks](https://github.com/logseq/logseq/blob/8ab397f/src/main/frontend/components/theme.css#L248-L261), [body leading](https://github.com/logseq/logseq/blob/8ab397f/src/main/frontend/common.css#L32-L38), [measure](https://github.com/logseq/logseq/blob/8ab397f/src/main/frontend/components/container.css#L493-L508).

The editor offers a serif reading mode and an iA Writer Mono mode, but the default stays sans. The 36px page title is the largest in the sample; it gives a daily note the feel of a dated page, not a file.

### Layout chrome

- 246px left sidebar, 960px main column, collapsible right sidebar for references.
- Every paragraph is an outliner block with a bullet. **Document mode** hides the bullets and tightens heading margins so an outline can be read as prose: [block.cljs](https://github.com/logseq/logseq/blob/8ab397f/src/main/frontend/components/block.cljs#L5220-L5223), [block.css](https://github.com/logseq/logseq/blob/8ab397f/src/main/frontend/components/block.css#L1193-L1210).
- Wide mode widens the column to 1,440px. No typewriter mode found in the frontend source.

### Distinctive decisions

1. **Document mode is a prose layer over an outliner.** The same document can be a bulleted graph or a clean page, which is a more interesting answer to "writer vs. database" than a separate app.
2. **A colored dark theme plus 16 accent families.** Logseq treats dark mode as a designed palette (teal ground, mint links), not an inverted light theme.

---

## 7. Zettlr

Snapshot: 13,934 stars · GPL-3.0 · `2ef0ba2` · [zettlr.com](https://www.zettlr.com) · [docs.zettlr.com](https://docs.zettlr.com)

### Visual language

| Role               | Light                                         | Dark                   |
| ------------------ | --------------------------------------------- | ---------------------- |
| Editor ground      | `#FFFFFF`                                     | `#2B2B2C`              |
| Ink                | `#50505A` (`--grey-5`)                        | `#F0F0F0` (`--grey-0`) |
| Accent / links     | `#1CB27E` (green)                             | `#1CB27E`              |
| App chrome         | `#F5F5F5` (non-vibrancy)                      | `#1E1E1E`              |
| Links (app chrome) | `rgb(60,88,201)`                              | `rgb(124,150,255)`     |
| Error              | `var(--red-2)` `#C82828`                      | same role              |
| Alternate grounds  | Bielefeld `#F3F3E8` beige; Bordeaux `#FFFFF8` | Bordeaux `#002B36`     |

Sources: [editor defaults](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/source/common/modules/markdown-editor/theme/editor.ts#L98-L154), [grey ramp and chrome](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/source/common/vue/window/WindowChrome.vue#L204-L212), [dark chrome](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/source/common/vue/window/WindowChrome.vue#L268-L282), [Berlin theme](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/source/common/modules/markdown-editor/theme/themes/berlin.ts#L18-L33).

Zettlr's default Berlin theme uses a green that is close to Mark Text's mint, but the editor body stays neutral gray. Green marks syntax, links, tags, and the cursor; it is not a background wash.

### Light/dark and theming

- Five editor themes, each with a light and dark variant: Berlin, Frankfurt, Bielefeld, Karl-Marx-Stadt, Bordeaux: [theme index](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/source/common/modules/markdown-editor/theme/index.ts#L17-L31).
- App dark mode supports `off`, `system`, `schedule`, `auto`, with schedule start/end (21:00/06:00 defaults); the editor can independently match, stay light, or stay dark: [config template](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/source/app/service-providers/config/get-config-template.ts#L332-L344).
- Default theme is Berlin: [config template](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/source/app/service-providers/config/get-config-template.ts#L497-L499).
- Custom CSS is an advertised feature: [README](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/README.md#L80).

### Typography

| Role            | Value                                                         |
| --------------- | ------------------------------------------------------------- |
| UI              | `system-ui`, 16px root                                        |
| Prose default   | System sans stack (Avenir Next, Helvetica, Segoe, …)          |
| Size / leading  | `1em` / 1.4                                                   |
| Measure         | Fluid: 50px padding normally; 5–30vw margins in fullscreen    |
| Berlin          | sans, green accent                                            |
| Frankfurt       | Crimson serif, blue accent                                    |
| Bielefeld       | Liberation Mono, orange accent, beige ground                  |
| Karl-Marx-Stadt | sans, red accent `#DC2D2D`                                    |
| Bordeaux        | Inconsolata monospace, cyan `#1BD4E9` + red, Solarized ground |

Sources: [base theme](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/source/common/modules/markdown-editor/theme/editor.ts#L100-L113), [theme-specific fonts](https://github.com/Zettlr/Zettlr/tree/2ef0ba2/source/common/modules/markdown-editor/theme/themes), [measure](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/source/win-main/MainEditor.vue#L698-L716).

**Zettlr is the only app where choosing a theme changes the typeface, not just the colors.** Berlin is a sans workbench; Frankfurt is a Crimson serif reading theme; Bielefeld is a mono drafting theme; Bordeaux is a Solarized mono theme. This makes "theme" mean "writing mode" as much as "palette".

The measure is fluid: 50px padding in a normal window, and 5–30vw margins in fullscreen depending on width. There is no fixed max-width, so a 4K window produces a very long line unless the user constrains the window.

### Layout chrome

- File manager sidebar, document tabs, main editor, right sidebar for references/attachments/outline.
- **Distraction-free mode** hides the file manager and right sidebar (the toolbar is optional via `hideToolbarInDistractionFree`) and can mute every non-active line to **20% opacity**: [App.vue](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/source/win-main/App.vue#L662-L676), [distraction-free.ts](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/source/common/modules/markdown-editor/plugins/distraction-free.ts#L27-L58).
- **Typewriter mode** adds `50vh` top/bottom margins, scrolls the caret to center, and draws 2px rules above and below the active line: [typewriter.ts](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/source/common/modules/markdown-editor/plugins/typewriter.ts#L28-L36), [typewriter.ts](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/source/common/modules/markdown-editor/plugins/typewriter.ts#L106-L112).

### Distinctive decisions

1. **Themes are typographic moods.** The five city names are not color skins; they change family, size relationships, ground, and syntax palette together.
2. **Distraction-free mutes context instead of hiding it.** Other lines stay in place at 20% opacity, so the writer keeps spatial orientation while the active line dominates. That is gentler than hiding everything.

---

## 8. Cross-cutting patterns

These are patterns across the five current codebases, not claims about every writing app in the world.

### 8.1 Neutral paper, softened ink

All five avoid pure black text. Light inks are `#4D4D4D`, `#32373F`, `#433F38`, `#50505A`, and Ghost's `oklch(16%)` near-black. Default grounds are white, not cream. Warm paper exists only as an alternate (Zettlr Bielefeld `#F3F3E8`, Bordeaux `#FFFFF8`).

**Implication:** "warm paper" is still a differentiator in 2026 OSS. If Sema ships manila, it will not look like a clone of the category leaders.

### 8.2 One accent, used for state rather than decoration

| App       | Default accent            | Where it appears                       | Contrast on light ground |
| --------- | ------------------------- | -------------------------------------- | ------------------------ |
| Mark Text | `#21B56F` green           | links, quotes, cursor, primary buttons | 2.66:1 (computed)        |
| Joplin    | `#155BDA` blue            | links, secondary buttons               | 5.93:1                   |
| Ghost     | none (near-black primary) | actions, focus                         | ~19:1                    |
| Logseq    | `#106BA3` blue            | links, active states                   | 5.75:1                   |
| Zettlr    | `#1CB27E` green           | syntax, links, tags, cursor            | 2.72:1                   |

Accent usage is sourced from [Mark Text's light token map](https://github.com/marktext/marktext/blob/e4ed4cf/packages/desktop/src/renderer/src/assets/styles/index.css#L49-L72), [Joplin's link/button tokens](https://github.com/laurent22/joplin/blob/575cb74/packages/lib/themes/light.ts#L20-L44), [Logseq's link tokens](https://github.com/logseq/logseq/blob/8ab397f/src/main/frontend/shui/vars-classic.css#L58-L63), and [Zettlr's syntax theme](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/source/common/modules/markdown-editor/theme/editor.ts#L330-L390).

Computed with WCAG 2.x relative luminance against `#FFFFFF`. The two green accents are below 3:1, which is a real accessibility weakness for link text; both apps use green for links as well as marks and cursors, and Zettlr sets `text-decoration: none`. Sema should not copy green-on-white for links.

Ghost is the outlier: it removes brand color from the writing chrome entirely. Color is content, not chrome.

### 8.3 Typography: sans UI, serif or sans prose, 15–20px, 1.4–1.6 leading

- **UI:** Inter (Ghost, Logseq), system UI (Zettlr), Open Sans (Mark Text), Roboto (Joplin). No serif UI anywhere.
- **Prose:** four default to sans; Ghost defaults to Georgia serif. Zettlr's alternate themes add Crimson serif and Inconsolata mono.
- **Size/leading:** 15–20px, 1.4–1.6. Sema's manuscript prototype at 19px/1.92 is airier than any of these; that is defensible for language-learning annotation, but it should be a deliberate choice, not an accident.
- **Mono:** only for code, metadata, or a deliberate alternate theme. Ghost's mono mode steps the body down to 0.85 scale and raises leading to 1.75, evidence that mono needs compensation to stay readable.

### 8.4 Measure is a design decision, not a leftover

| App       | Measure                         | Character                   |
| --------- | ------------------------------- | --------------------------- |
| Ghost     | 740px fixed                     | book-like, prose-first      |
| Mark Text | 800px fixed (configurable)      | editor-like, wider          |
| Logseq    | 960px (1,440px wide)            | outliner / database         |
| Joplin    | fluid (0); 600px recommended    | notes, user-controlled      |
| Zettlr    | fluid (50px; 5–30vw fullscreen) | workbench, window-dependent |

The prose-first app (Ghost) has the narrowest fixed measure. The outliner (Logseq) has the widest. Sema is prose-first with an inspector, so Ghost's 740px is a better starting point than Mark Text's 800px or Logseq's 960px. A 660–700px canvas at 18–19px is roughly a 65–75-character line.

### 8.5 Chrome recedes; the text does not

Every app has a way to reduce chrome, but they do it differently:

- Mark Text: focus mode dims non-active blocks to 25%; typewriter pads 50vh.
- Zettlr: distraction-free hides sidebars and mutes non-active lines to 20%; typewriter centers the caret with rules.
- Ghost: chrome fades automatically while typing, returns on 10px of pointer travel.
- Logseq: document mode removes bullets; wide mode changes measure.
- Joplin: none. It is the only app that keeps the full database chrome at all times.

The pattern is **reduce chrome, keep orientation**. None of the good examples hides the document itself or replaces it with a blank screen.

### 8.6 Theming is infrastructure, with an escape hatch

| App       | Mechanism                                         | System-aware                     | User CSS                                |
| --------- | ------------------------------------------------- | -------------------------------- | --------------------------------------- |
| Mark Text | CSS variable bundles swapped at runtime           | yes, separate light/dark choices | yes, `customCss`                        |
| Joplin    | JS theme objects → CSS variables, semantic groups | yes, preferred pair              | yes, `userstyle.css` / `userchrome.css` |
| Ghost     | Shade semantic tokens + `html.dark`               | yes, per-user `nightShift`       | no admin CSS                            |
| Logseq    | `--ls-*` tokens + `data-theme` / `data-color`     | yes                              | custom CSS via config                   |
| Zettlr    | CodeMirror theme objects, light/dark pairs        | yes, schedule/auto               | custom CSS                              |

The mature pattern is: **semantic token names, light/dark pairs, system-follow with an explicit override, and a documented escape hatch**. All five expose a token layer strong enough to restyle the app without rewriting components, though the degree varies from Ghost's single semantic set to Joplin's four groups.

### 8.7 Notable outliers

- **Logseq** is the only default colored dark ground (`#002B36`), the only outliner, and the only app with 16 accent families. It treats the graph as the product and prose as a view.
- **Ghost** is the only monochrome admin and the only serif-by-default prose surface. It also has the most automatic focus behavior.
- **Zettlr** is the only app where a theme changes the typeface. Its line-muting at 20% is the most opinionated reading-comfort choice in the sample.
- **Joplin** is the densest and most database-like. Its four semantic color schemes are the most rigorous token architecture, but its 12px chrome and lack of a focus mode make it a poor model for a teaching surface.
- **Mark Text** has the largest theme catalog (32 alternates) and the most explicit focus/typewriter controls. It is the closest to a "writer's editor" among the desktop apps.

### 8.8 What is absent

- **No warm dark default.** Every dark theme is neutral charcoal or Solarized teal. A warm chalkboard dark would be genuinely new.
- **No red brand accent in a default theme.** Red appears only as error/destructive (Joplin) or as a non-default theme accent (Zettlr Karl-Marx-Stadt `#DC2D2D`, Bordeaux). No default theme uses red as its primary accent.
- **No two-ink system.** Every app except Ghost pairs a neutral with blue or green; none restricts itself to black + red.
- **No pure black or pure white text.** Even Ghost's near-black is `oklch(16%)`.
- **No flat-only UI.** Ghost uses frosted glass and shadows ([theme-variables.css](https://github.com/TryGhost/Ghost/blob/62de01b/apps/shade/theme-variables.css#L47-L60)); Mark Text uses floating shadows ([index.css](https://github.com/marktext/marktext/blob/e4ed4cf/packages/desktop/src/renderer/src/assets/styles/index.css#L85-L93)). Sema's flat direction is a countertrend and will need tone/rule hierarchy to replace elevation.

---

## 9. Implications for Sema's three themes

Sema's situation is different from all five: the writing surface is paired with a **review inspector** that must show errors, explanations in L1, and suggested fixes. That makes "chrome recedes" only half-true. The inspector is part of the work; it should be quiet, but it cannot disappear.

### 9.1 Shared architecture, before the three palettes

1. **Use three token namespaces, not one.**
   - `--surface-*` for chrome, paper, cards, inspector.
   - `--text-*` for ink, secondary, muted.
   - `--feedback-*` for issue severity, underline/squiggle, margin numbers, selected issue. Feedback tokens must never be reused by buttons, links, or headings.

   This mirrors Joplin's four semantic groups and Ghost's separation of editor typography from UI, and it is the only way "corrections-only red" survives contact with real components.

2. **Separate prose tokens from UI tokens.** Give the writing canvas its own `--prose-font`, `--prose-size`, `--prose-leading`, `--measure`. Let the user change prose size/leading without scaling the inspector. Mark Text exposes family, size, line height, and max width; Joplin exposes family and size; Ghost exposes family and lets the editor font differ from the published output. Sema should expose **three curated presets**, not a full font dialog, to keep the themes coherent.

3. **Keep the L1 voice in the UI sans.** The prototype already does this: target text in Newsreader, Chinese explanations in Songti (`prototype/sema-ui-prototype.html#L183`, `#L209`). This matches Ghost's split and is right for Sema: the target language is the reading object; the explanation is interface copy. Bump `12.5px` explanation text to ~13.5–14.5px; it is read, not metadata.

4. **Fix the measure.** Use a 660–700px writing column at 18–19px, with the inspector at 340–360px (Ghost's settings panel is 350px). Total ≈ 1,040–1,060px plus gutters. Below ~1,100px window width, collapse the inspector to an overlay rather than squeezing the prose below ~45 characters. Do not copy Mark Text's 800px or Logseq's 960px; both are wider than a prose-first teaching surface wants.

5. **Do not auto-hide feedback chrome.** Ghost can fade its header because the header is not the work. Sema's issue count, current issue, and "next/previous" controls are the work. Fade only nonessential chrome (window title, document metadata, secondary toolbar) and keep the inspector's active issue visible. If you want Ghost's calm, use its 150–200ms opacity transition, not its disappearance ([index.css](https://github.com/TryGhost/Ghost/blob/62de01b/apps/admin/src/index.css#L96-L114)).

6. **Theme switching:** offer `Paper`, `Chalkboard`, `Manila` explicitly, plus `Follow system` that maps light → Paper and dark → Chalkboard. Manila stays manual. Store the choice per profile alongside UI language; Joplin stores theme globally, Ghost per user, Zettlr per app — per profile is the natural Sema equivalent.

7. **Flat hierarchy:** use three tone steps + 1px rules. Reserve one shadow for floating popovers/tooltips only. Ghost's glass/shadows and Mark Text's float shadows show what you are choosing not to do; Logseq's `#FFFFFF / #F7F7F7 / #EAEAEA` shows that tone steps alone can carry hierarchy.

### 9.2 Theme A — cool-paper light "exercise book" (ink navy + corrections-only red)

**What to borrow:** Mark Text's quiet white canvas and margin-gutter idea; Joplin's softened ink (`#32373F`); Ghost's serif prose; Logseq's three-step surface ramp.

**What to avoid:** the current prototype uses `#A63D30` as a general `--accent` in the two-pane variant (`prototype/sema-ui-prototype.html#L408`). That breaks "corrections-only red" immediately: the same red would mean "primary button", "selected tab", and "grammar error". Make the UI accent **ink navy** (`#20272C`) and move red into `--feedback-*`.

Concrete directions:

| Role                | Starting point | Note                                                                    |
| ------------------- | -------------- | ----------------------------------------------------------------------- |
| Desk / chrome       | `#E4E7DF`      | Cool green-gray; keep chroma low so it does not read mint               |
| Paper               | `#FCFBF6`      | Warm-neutral; if you want "cool paper", shift toward `#F7F9F5` and test |
| Ink                 | `#20272C`      | 12.1:1 on `#E4E7DF`; consistent with the sample's softened inks         |
| Secondary ink       | `#5F665D`      | 4.74:1 on the desk tone                                                 |
| UI accent           | `#20272C`      | Links: ink + underline; focus ring: ink                                 |
| Feedback red        | `#A63D30`      | 6.08:1 on `#FCFBF6`; passes for text                                    |
| Selected issue wash | `#F3E5DF`      | `#8A2F24` on it = 6.80:1                                                |
| Rule                | `#DCDDD4`      | Decorative; no contrast requirement                                     |

- Use red only for issue numbers, squiggles/underlines, margin ticks, and the selected issue's rule. Never for primary buttons, tabs, headings, or links.
- Pair red with **shape**: a number in the margin and a dotted/solid underline. Color-blind users must still see where the issue is.
- Keep the paper/chrome temperature consistent. The prototype's desk is cool (`#E4E7DF` chrome, `#F1F1EA` page bed) while its paper is warm (`#FCFBF6`); that can read as two different papers. Pick one temperature and let the desk be a darker step of it.
- Type: Newsreader 19px / 1.8–1.85 for target text; Instrument Sans 13–14px for UI; Songti 13.5–14.5 / 1.8 for L1 explanations. The prototype's 1.92 leading is generous; keep it only if margin notes need the vertical room.

### 9.3 Theme B — flat chalkboard green dark (chalk white + one accent)

**What to borrow:** Logseq's willingness to use a colored dark ground; Joplin's dark-mode accent lightening; Zettlr's flat rules and line-focused typewriter.

**What to avoid:** saturated "pool table" green and pure black. A chalkboard is a low-chroma green-gray, not a terminal green. Also avoid green-on-green error marks; red and green are the worst pair for color-blind readers.

Concrete directions:

| Role         | Starting point                         | Note                                                                                            |
| ------------ | -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Ground       | `#191917` or a green-shifted `#1A211D` | The prototype's `#191917` is warm-neutral, not green; shift hue slightly if you want chalkboard |
| Panel        | `#1E1D1A`                              | One tone step, no shadow                                                                        |
| Card         | `#23221E`                              | Two steps; selected card adds a 1px accent rule                                                 |
| Chalk ink    | `#EAE4D6`                              | 13.89:1 on `#191917`; warmer than white                                                         |
| Secondary    | `#A8A192`                              | 6.86:1; quiet but readable                                                                      |
| Accent       | `#D9A65B`                              | 8.01:1; the one chromatic accent                                                                |
| Feedback red | `#E08A7E`                              | 6.80:1 on `#191917`; a chalk-pink, not a traffic red                                            |
| Rule         | `rgba(255,255,255,0.10)`               | Flat 1px separators                                                                             |

- Make the green a **ground**, not a highlight. If everything is green-tinted, the accent stops working. Keep chroma under control (roughly C ≤ 0.02 in OKLCH terms) and let the chalk ramp carry hierarchy.
- The single accent is the amber. Use it for caret, links, focus rings, selected issue rule, and key numbers. The feedback red is a semantic exception, not a second brand color; keep its area tiny.
- Flat means no gradients, no drop shadows, no glass. Use tone steps and 1px rules; reserve elevation for the one popover that must float.
- Type: Spectral 18.5 / 1.9 for target text, IBM Plex Sans 13–14 for UI, IBM Plex Mono only for issue numbers and word counts. Do not set prose in mono; Ghost's mono mode had to shrink to 0.85 scale and raise leading to 1.75 to remain readable.
- Check red-green discrimination: the issue marker needs a number/underline, not just a hue.

### 9.4 Theme C — flat warm manila, two-ink discipline (typewriter black + oxide red)

**What to borrow:** Zettlr Bielefeld's beige ground (`#F3F3E8`) and Karl-Marx-Stadt/Bordeaux's willingness to use red as an editor accent; Ghost's serif body and mono metadata.

**What to avoid:** blue links, bright red, and mono body text. "Two-ink" is a discipline, not a palette suggestion: every non-paper color must be black or oxide.

Concrete directions:

| Role              | Starting point  | Note                                |
| ----------------- | --------------- | ----------------------------------- |
| Desk              | `#DED0B2`       | Darker manila step                  |
| Paper             | `#E8DCC0`       | 5.03:1 for oxide; 12.58:1 for black |
| Ink               | `#1F1B16`       | Typewriter black, warm not neutral  |
| Secondary ink     | `#5A4A3A`       | 6.23:1 on manila                    |
| UI accent / links | `#1F1B16`       | Links: ink + underline; no blue     |
| Feedback red      | `#9C3B26`       | 5.03:1; oxide, not scarlet          |
| Rule              | `#C9B99A`       | 1.42:1 — decorative only            |
| Selection         | oxide at 12–15% | Keep text black                     |

- Set `accent-color: #9C3B26` for native controls so checkboxes/radios do not introduce a system blue.
- Red area budget: issue numbers, margin rules, squiggles, selected-issue underline, maybe a thin top rule. No red buttons, no red headings, no red body text.
- Typewriter voice: use a mono for **metadata** (word count, issue IDs, timestamps, scene labels) and a serif/sans for prose. If you try mono prose, you must copy Ghost's compensation (smaller size, 1.75 leading), and it will still tire readers over a long session.
- Flat texture: no paper-grain image; the manila tone is the texture. Use 1px rules and generous margins. If you want a printed-page feel, a very low-contrast halftone/noise overlay is possible, but it fights "flat" and complicates screenshot/contrast testing.
- Contrast guardrail: if you lighten the paper to `#F1E7D2`, oxide rises to 5.58:1; if you darken it to `#E4D6B8`, oxide drops to 4.76:1. Keep the ground in the `#E8DCC0`–`#F1E7D2` range.

### 9.5 What Sema should not copy

| Don't copy                              | Why                                                      | Source                                                                                                           |
| --------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Green link text on white                | Mark Text 2.66:1, Zettlr 2.72:1 — below 3:1              | computed from palettes above                                                                                     |
| Joplin's 12px chrome                    | Too dense for L1 explanations and issue metadata         | [theme.ts](https://github.com/laurent22/joplin/blob/575cb74/packages/lib/theme.ts#L36-L50)                       |
| Logseq's outliner bullets for prose     | Even Logseq needs a document mode to hide them           | [block.cljs](https://github.com/logseq/logseq/blob/8ab397f/src/main/frontend/components/block.cljs#L5220-L5223)  |
| Zettlr's fluid measure                  | A 4K window produces very long lines without a max-width | [MainEditor.vue](https://github.com/Zettlr/Zettlr/blob/2ef0ba2/source/win-main/MainEditor.vue#L698-L739)         |
| Ghost's auto-hiding chrome for feedback | Issue status is the work, not decoration                 | [writing-focus.ts](https://github.com/TryGhost/Ghost/blob/62de01b/apps/admin/src/editor/writing-focus.ts#L1-L12) |
| Red as a brand accent                   | It collapses "error" and "action" into one signal        | prototype `#L408`; Joplin/Zettlr use red only for error/alternate                                                |

---

## 10. Verification notes and limits

- **Source-only.** No app was launched for this note; layout and type rendering are inferred from CSS/TS, not screenshots. Electron/web font substitution can change apparent size and contrast.
- **Stars are a snapshot.** Queried 2026-11-19 (UTC+8) via `api.github.com/repos/<owner>/<repo>` and the GitLab API for Apostrophe. Counts include dormant-project accumulated stars; Mark Text is active again (v0.24.0-dev, pushed 2026-11-17).
- **Ghost hex values are approximate.** Ghost's palette is authored in OKLCH; the hex values marked "≈" were converted with the standard OKLCH→sRGB formula. The OKLCH values are the source of truth.
- **Contrast ratios are computed** with WCAG 2.x relative luminance against the stated ground. They do not account for font weight, antialiasing, or display gamma.
- **Joplin's missing focus mode is a source-search result**, not proof that no plugin provides one. The core desktop package has no such feature code.
- **Zettlr's measure** is inferred from padding rules; there may be a max-width applied at runtime that is not visible in the files cited.
- **The top-five cut is sensitive to the relevance screen.** If Ghost and Logseq are excluded as "not prose-first", the next candidates are HedgeDoc and Standard Notes, which would produce a less useful design sample. The selection is stated openly so it can be challenged.
